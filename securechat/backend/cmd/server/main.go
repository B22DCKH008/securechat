// Command server runs one SecureChat backend instance:
// REST API + WebSocket gateway + gateway Kafka consumer + (leader-elected) outbox relay.
//
// Run two instances with different INSTANCE_ID (gw-A, gw-B) to test cross-instance routing.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"

	"github.com/securechat/backend/internal/auth"
	"github.com/securechat/backend/internal/config"
	"github.com/securechat/backend/internal/delivery"
	"github.com/securechat/backend/internal/gateway"
	"github.com/securechat/backend/internal/httpapi"
	"github.com/securechat/backend/internal/logger"
	"github.com/securechat/backend/internal/outbox"
	"github.com/securechat/backend/internal/platform/kafka"
	"github.com/securechat/backend/internal/platform/objectstore"
	"github.com/securechat/backend/internal/platform/postgres"
	"github.com/securechat/backend/internal/presence"
	"github.com/securechat/backend/internal/ratelimit"
	"github.com/securechat/backend/internal/service/attachments"
	"github.com/securechat/backend/internal/service/keys"
	"github.com/securechat/backend/internal/service/messaging"
	"github.com/securechat/backend/internal/service/users"
	"github.com/securechat/backend/internal/store"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		slog.Error("config", "err", err)
		os.Exit(1)
	}
	log := logger.New(cfg.LogLevel).With("instance", cfg.InstanceID)
	if err := run(cfg, log); err != nil {
		log.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func run(cfg config.Config, log *slog.Logger) error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	// --- infrastructure ---
	pool, err := postgres.NewPool(ctx, cfg.PostgresDSN, cfg.PostgresMaxConns)
	if err != nil {
		return err
	}
	defer pool.Close()

	rdb := redis.NewClient(&redis.Options{Addr: cfg.RedisAddr, Password: cfg.RedisPassword, DB: cfg.RedisDB})
	defer rdb.Close()
	if err := rdb.Ping(ctx).Err(); err != nil {
		// Redis is not on the durable path: start degraded rather than refuse (RS39).
		log.Warn("redis unavailable at startup; presence/rate-limit degraded", "err", err)
	}

	producer, err := kafka.NewProducer(cfg.KafkaBrokers, cfg.InstanceID+"-producer")
	if err != nil {
		return err
	}
	defer producer.Close()

	// --- services ---
	issuer := auth.NewIssuer(cfg.JWTSecret, cfg.JWTTTL)
	authSvc, err := auth.NewService(pool, issuer, cfg.DevLoginEnabled)
	if err != nil {
		return err
	}
	msgSvc := messaging.New(pool, messaging.Topics{Messages: cfg.KafkaTopicMessages, Receipts: cfg.KafkaTopicReceipts}, int(cfg.WSMaxMessageBytes))
	keySvc := keys.New(pool)
	limiter := ratelimit.New(rdb, cfg.RateLimitPerSecond, log)
	registry := presence.NewRegistry(rdb, cfg.InstanceID, cfg.PresenceTTL)

	hub := gateway.NewHub(cfg.WSMaxConnsPerUser)
	wsHandler := gateway.NewHandler(hub, msgSvc, registry, limiter, authSvc, gateway.Options{
		AllowedOrigins: cfg.WSAllowedOrigins,
		PingInterval:   cfg.WSPingInterval,
		PongTimeout:    cfg.WSPongTimeout,
		SendBuffer:     cfg.WSSendBuffer,
		MaxFrameBytes:  cfg.WSMaxFrameBytes,
	}, log)

	var devLogin func(context.Context, string) (uuid.UUID, error)
	if cfg.DevLoginEnabled {
		log.Warn("AUTH_DEV_LOGIN_ENABLED=true – never enable in production")
		devLogin = func(ctx context.Context, username string) (uuid.UUID, error) {
			u, err := store.UpsertUser(ctx, pool, username)
			return u.ID, err
		}
	}

	var media *attachments.Service
	var objects *objectstore.S3
	if ac := cfg.Attachments; ac.Enabled {
		objects, err = objectstore.New(objectstore.Config{Endpoint: ac.S3Endpoint, PublicEndpoint: ac.S3PublicEndpoint,
			AccessKey: ac.S3AccessKey, SecretKey: ac.S3SecretKey, Bucket: ac.S3Bucket, Region: ac.S3Region, CORSOrigins: ac.CORSOrigins})
		if err != nil {
			return err
		}
		media = attachments.New(pool, objects, attachments.Limits{MaxBytes: ac.MaxBytes, UserQuotaBytes: ac.UserQuotaBytes,
			URLTTL: ac.URLTTL, PendingTTL: ac.PendingTTL, Retention: ac.Retention})
	}

	router := httpapi.NewRouter(httpapi.Deps{
		Attachments: media, Presence: registry,
		Messaging: msgSvc, Keys: keySvc, Users: users.New(pool), Auth: authSvc, Limiter: limiter, WS: wsHandler,
		DevLogin: devLogin, Log: log, InstanceID: cfg.InstanceID,
		Ready: func(ctx context.Context) error { return pool.Ping(ctx) }, // Kafka/Redis are not required for readiness (KF8)
	})

	// --- background workers ---
	var wg sync.WaitGroup
	bg, cancelBG := context.WithCancel(context.Background())
	defer cancelBG()

	// RS29: drop entries a previous crash of this INSTANCE_ID left behind.
	cleanCtx, cleanCancel := context.WithTimeout(ctx, 3*time.Second)
	n, err := registry.CleanupInstance(cleanCtx)
	cleanCancel()
	if err != nil {
		log.Warn("presence cleanup failed", "err", err)
	} else if n > 0 {
		log.Info("removed stale presence entries", "count", n)
	}

	deliveryRouter := delivery.NewRouter(hub, 100_000)
	var relayPublisher outbox.Publisher = producer
	switch cfg.DeliveryTransport {
	case config.TransportKafka:
		consumer, err := kafka.NewGatewayConsumer(cfg.KafkaBrokers, cfg.KafkaConsumerGroup, cfg.KafkaStartFromLatest, cfg.KafkaStaticMember,
			cfg.KafkaTopicMessages, cfg.KafkaTopicReceipts)
		if err != nil {
			return err
		}
		defer consumer.Close()
		retryGroup := cfg.KafkaConsumerGroup + ".retry"
		retryConsumer, err := kafka.NewRetryConsumer(cfg.KafkaBrokers, retryGroup, cfg.KafkaStaticMember, cfg.KafkaTopicRetry)
		if err != nil {
			return err
		}
		defer retryConsumer.Close()
		policy := delivery.RetryPolicy{Topic: cfg.KafkaTopicRetry, Group: retryGroup,
			MaxAttempts: cfg.RetryMaxAttempts, BaseDelay: cfg.RetryBaseDelay, MaxDelay: cfg.RetryMaxDelay}
		kc := delivery.NewKafkaConsumer(consumer, producer, deliveryRouter, cfg.KafkaTopicDLQ, log).WithRetry(policy)
		rc := delivery.NewRetryConsumer(retryConsumer, producer, deliveryRouter, cfg.KafkaTopicDLQ, policy, log)
		wg.Add(2)
		go func() { defer wg.Done(); kc.Run(bg) }()
		go func() { defer wg.Done(); rc.Run(bg) }()
		if cfg.ConsumerLagInterval > 0 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				kafka.RunLagMonitor(bg, consumer, cfg.ConsumerLagInterval, log.With("component", "lag-monitor"), cfg.KafkaConsumerGroup, retryGroup)
			}()
		}
	case config.TransportRedis:
		// EXP13 comparison mode: the relay PUBLISHes to Redis and every instance
		// SUBSCRIBEs. Non-durable realtime path; PostgreSQL sync still recovers.
		log.Warn("DELIVERY_TRANSPORT=redis (experiment mode, non-durable realtime path)")
		sub := delivery.NewRedisSubscriber(rdb, deliveryRouter, log, cfg.KafkaTopicMessages, cfg.KafkaTopicReceipts)
		wg.Add(1)
		go func() { defer wg.Done(); sub.Run(bg) }()
		relayPublisher = delivery.NewRedisPublisher(rdb)
	}

	if media != nil {
		wg.Add(2)
		// Object storage is optional for chat: prepare it in the background and
		// keep it out of readiness so an outage only affects media.
		go func() { defer wg.Done(); ensureBucket(bg, objects, log) }()
		go func() { defer wg.Done(); media.RunCleanup(bg, cfg.Attachments.CleanupInterval, log) }()
	}

	if cfg.RelayEnabled {
		relay := outbox.NewRelay(pool, relayPublisher, outbox.Config{
			PollInterval: cfg.RelayPollInterval, BatchSize: cfg.RelayBatchSize,
			LockID: cfg.RelayAdvisoryLockID, Retention: cfg.OutboxRetention,
		}, log)
		wg.Add(1)
		go func() { defer wg.Done(); relay.Run(bg) }()
	}

	// --- HTTP ---
	srv := &http.Server{Addr: cfg.HTTPAddr, Handler: router, ReadHeaderTimeout: 5 * time.Second}
	errCh := make(chan error, 1)
	go func() {
		log.Info("listening", "addr", cfg.HTTPAddr, "transport", cfg.DeliveryTransport)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	select {
	case <-ctx.Done():
	case err := <-errCh:
		return err
	}

	// --- graceful shutdown (RS29): close WS so clients reconnect elsewhere and resync ---
	log.Info("shutting down")
	hub.CloseAll("server shutting down")
	shCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(shCtx)
	cancelBG()
	wg.Wait()
	if _, err := registry.CleanupInstance(shCtx); err != nil {
		log.Warn("presence cleanup on shutdown failed", "err", err)
	}
	return nil
}

// ensureBucket retries until the bucket exists with its CORS rule.
func ensureBucket(ctx context.Context, s *objectstore.S3, log *slog.Logger) {
	delay := time.Second
	for ctx.Err() == nil {
		op, cancel := context.WithTimeout(ctx, 10*time.Second)
		err := s.EnsureBucket(op)
		cancel()
		if err == nil {
			log.Info("object storage ready")
			return
		}
		log.Warn("object storage not ready; media unavailable", "err", err)
		select {
		case <-ctx.Done():
		case <-time.After(delay):
		}
		delay = min(delay*2, 30*time.Second)
	}
}
