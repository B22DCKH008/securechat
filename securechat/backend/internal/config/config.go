// Package config loads all runtime configuration from environment variables (INF2).
// Never hard-code secrets; every value has a safe development default.
package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

// DeliveryTransport selects the realtime fan-out path (KF16 / EXP13).
type DeliveryTransport string

const (
	TransportKafka DeliveryTransport = "kafka"
	TransportRedis DeliveryTransport = "redis" // fallback / comparison only
)

type Config struct {
	InstanceID string // stable per instance, e.g. "gw-A" (KF10)
	HTTPAddr   string
	LogLevel   string

	PostgresDSN      string
	PostgresMaxConns int32

	RedisAddr     string
	RedisPassword string
	RedisDB       int

	KafkaBrokers         []string
	KafkaTopicMessages   string
	KafkaTopicReceipts   string
	KafkaTopicRetry      string
	KafkaTopicDLQ        string
	KafkaConsumerGroup   string // defaults to InstanceID: one group per instance (KF7)
	KafkaStartFromLatest bool
	KafkaStaticMember    bool
	RetryMaxAttempts     int           // chat.retry attempts before chat.dlq (KF11)
	RetryBaseDelay       time.Duration // first retry delay; doubles per attempt, full jitter
	RetryMaxDelay        time.Duration
	ConsumerLagInterval  time.Duration // KF9 lag metric period; 0 disables

	DeliveryTransport DeliveryTransport

	RelayEnabled        bool
	RelayPollInterval   time.Duration
	RelayBatchSize      int
	RelayAdvisoryLockID int64
	OutboxRetention     time.Duration

	JWTSecret          string
	JWTTTL             time.Duration
	DevLoginEnabled    bool
	WSAllowedOrigins   []string
	WSPingInterval     time.Duration
	WSPongTimeout      time.Duration
	WSSendBuffer       int
	WSMaxConnsPerUser  int
	WSMaxMessageBytes  int64 // decoded ciphertext limit for REST and WS (legacy env name)
	WSMaxFrameBytes    int64 // complete inbound WS JSON message, including base64 and metadata
	RateLimitPerSecond int
	PresenceTTL        time.Duration

	Attachments AttachmentConfig
}

// AttachmentConfig configures encrypted media storage. Disabled by default.
type AttachmentConfig struct {
	Enabled          bool
	S3Endpoint       string // backend → store
	S3PublicEndpoint string // client → store (signed URLs cover this host)
	S3AccessKey      string
	S3SecretKey      string
	S3Bucket         string
	S3Region         string
	CORSOrigins      []string // exact browser origins allowed to read responses
	MaxBytes         int64    // ciphertext bytes per file
	UserQuotaBytes   int64
	URLTTL           time.Duration
	PendingTTL       time.Duration
	Retention        time.Duration
	CleanupInterval  time.Duration
}

func (a AttachmentConfig) validate() error {
	if !a.Enabled {
		return nil
	}
	if a.S3Endpoint == "" || a.S3PublicEndpoint == "" || a.S3AccessKey == "" || a.S3SecretKey == "" || len(a.S3Bucket) < 3 {
		return fmt.Errorf("attachments require S3_ENDPOINT, S3_PUBLIC_ENDPOINT, S3_ACCESS_KEY, S3_SECRET_KEY and S3_BUCKET")
	}
	if a.MaxBytes <= 0 || a.UserQuotaBytes < a.MaxBytes || a.Retention <= 0 || a.CleanupInterval <= 0 {
		return fmt.Errorf("invalid attachment size, quota, retention or cleanup interval")
	}
	// An upload URL must die before its unfinished row is cleaned up, otherwise a
	// late upload would leave an object nothing refers to.
	if a.URLTTL < time.Second || a.URLTTL > time.Hour || a.PendingTTL <= a.URLTTL {
		return fmt.Errorf("ATTACHMENT_URL_TTL must be within 1s..1h and shorter than ATTACHMENT_PENDING_TTL")
	}
	return nil
}

func Load() (Config, error) {
	c := Config{
		InstanceID: env("INSTANCE_ID", "gw-A"),
		HTTPAddr:   env("HTTP_ADDR", ":8080"),
		LogLevel:   env("LOG_LEVEL", "info"),

		PostgresDSN:      env("POSTGRES_DSN", "postgres://securechat:securechat@localhost:5432/securechat?sslmode=disable"),
		PostgresMaxConns: int32(envInt("POSTGRES_MAX_CONNS", 20)),

		RedisAddr:     env("REDIS_ADDR", "localhost:6379"),
		RedisPassword: env("REDIS_PASSWORD", ""),
		RedisDB:       envInt("REDIS_DB", 0),

		KafkaBrokers:         strings.Split(env("KAFKA_BROKERS", "localhost:9092"), ","),
		KafkaTopicMessages:   env("KAFKA_TOPIC_MESSAGES", "chat.messages"),
		KafkaTopicReceipts:   env("KAFKA_TOPIC_RECEIPTS", "chat.receipts"),
		KafkaTopicRetry:      env("KAFKA_TOPIC_RETRY", "chat.retry"),
		KafkaTopicDLQ:        env("KAFKA_TOPIC_DLQ", "chat.dlq"),
		KafkaConsumerGroup:   env("KAFKA_CONSUMER_GROUP", ""),
		KafkaStartFromLatest: envBool("KAFKA_START_FROM_LATEST", true),
		KafkaStaticMember:    envBool("KAFKA_STATIC_MEMBERSHIP", true),
		RetryMaxAttempts:     envInt("KAFKA_RETRY_MAX_ATTEMPTS", 5),
		RetryBaseDelay:       envDuration("KAFKA_RETRY_BASE_DELAY", 500*time.Millisecond),
		RetryMaxDelay:        envDuration("KAFKA_RETRY_MAX_DELAY", 30*time.Second),
		ConsumerLagInterval:  envDuration("KAFKA_LAG_INTERVAL", 15*time.Second),

		DeliveryTransport: DeliveryTransport(env("DELIVERY_TRANSPORT", string(TransportKafka))),

		RelayEnabled:        envBool("RELAY_ENABLED", true),
		RelayPollInterval:   envDuration("RELAY_POLL_INTERVAL", 100*time.Millisecond),
		RelayBatchSize:      envInt("RELAY_BATCH_SIZE", 200),
		RelayAdvisoryLockID: int64(envInt("RELAY_ADVISORY_LOCK_ID", 727001)),
		OutboxRetention:     envDuration("OUTBOX_RETENTION", 24*time.Hour),

		JWTSecret:          env("JWT_SECRET", ""),
		JWTTTL:             envDuration("JWT_TTL", 15*time.Minute),
		DevLoginEnabled:    envBool("AUTH_DEV_LOGIN_ENABLED", false),
		WSAllowedOrigins:   strings.Split(env("WS_ALLOWED_ORIGINS", "localhost:*"), ","),
		WSPingInterval:     envDuration("WS_PING_INTERVAL", 20*time.Second),
		WSPongTimeout:      envDuration("WS_PONG_TIMEOUT", 10*time.Second),
		WSSendBuffer:       envInt("WS_SEND_BUFFER", 256),
		WSMaxConnsPerUser:  envInt("WS_MAX_CONNS_PER_USER", 5),
		WSMaxMessageBytes:  int64(envInt("WS_MAX_MESSAGE_BYTES", 64*1024)),
		WSMaxFrameBytes:    int64(envInt("WS_MAX_FRAME_BYTES", 128*1024)),
		RateLimitPerSecond: envInt("RATE_LIMIT_PER_SECOND", 20),
		PresenceTTL:        envDuration("PRESENCE_TTL", 60*time.Second),

		Attachments: AttachmentConfig{
			Enabled:          envBool("ATTACHMENTS_ENABLED", false),
			S3Endpoint:       env("S3_ENDPOINT", ""),
			S3PublicEndpoint: env("S3_PUBLIC_ENDPOINT", ""),
			S3AccessKey:      env("S3_ACCESS_KEY", ""),
			S3SecretKey:      env("S3_SECRET_KEY", ""),
			S3Bucket:         env("S3_BUCKET", "securechat-media"),
			S3Region:         env("S3_REGION", "us-east-1"),
			CORSOrigins:      strings.Split(env("S3_CORS_ORIGINS", "http://localhost:5173"), ","),
			MaxBytes:         int64(envInt("ATTACHMENT_MAX_BYTES", 25<<20+16)),
			UserQuotaBytes:   int64(envInt("ATTACHMENT_USER_QUOTA_BYTES", 500<<20)),
			URLTTL:           envDuration("ATTACHMENT_URL_TTL", 10*time.Minute),
			PendingTTL:       envDuration("ATTACHMENT_PENDING_TTL", time.Hour),
			Retention:        envDuration("ATTACHMENT_RETENTION", 720*time.Hour),
			CleanupInterval:  envDuration("ATTACHMENT_CLEANUP_INTERVAL", 5*time.Minute),
		},
	}
	if c.KafkaConsumerGroup == "" {
		c.KafkaConsumerGroup = c.InstanceID
	}
	return c, c.validate()
}

func (c Config) validate() error {
	if len(c.JWTSecret) < 32 {
		return fmt.Errorf("JWT_SECRET must be set and at least 32 bytes")
	}
	if strings.HasPrefix(c.JWTSecret, "change-me") {
		return fmt.Errorf("JWT_SECRET must be changed from the example value")
	}
	if c.JWTTTL <= 0 || c.JWTTTL > 24*time.Hour {
		return fmt.Errorf("JWT_TTL must be positive and at most 24h")
	}
	if c.PostgresMaxConns < 3 || c.RelayBatchSize < 1 || c.RelayPollInterval <= 0 || c.OutboxRetention <= 0 {
		return fmt.Errorf("invalid database pool or relay configuration")
	}
	if c.WSPingInterval <= 0 || c.WSPongTimeout <= 0 || c.WSSendBuffer < 1 || c.WSMaxConnsPerUser < 1 || c.WSMaxMessageBytes < 1 || c.RateLimitPerSecond < 1 {
		return fmt.Errorf("invalid websocket or rate limit configuration")
	}
	// Reserve 8 KiB for metadata (at most 4 KiB), IDs, ref and JSON framing.
	// Divide before multiplying to avoid overflow for invalid large settings.
	if c.WSMaxFrameBytes <= 8*1024 || c.WSMaxMessageBytes > ((c.WSMaxFrameBytes-8*1024)/4)*3 {
		return fmt.Errorf("WS_MAX_FRAME_BYTES must fit base64 ciphertext from WS_MAX_MESSAGE_BYTES plus 8192 bytes of envelope overhead")
	}
	if c.RetryMaxAttempts < 1 || c.RetryBaseDelay <= 0 || c.RetryMaxDelay < c.RetryBaseDelay || c.RetryMaxDelay > 5*time.Minute || c.ConsumerLagInterval < 0 {
		return fmt.Errorf("invalid Kafka retry/lag configuration")
	}
	if c.PresenceTTL <= c.WSPingInterval+c.WSPongTimeout {
		return fmt.Errorf("PRESENCE_TTL must exceed WS_PING_INTERVAL + WS_PONG_TIMEOUT so live connections do not expire")
	}
	if err := c.Attachments.validate(); err != nil {
		return err
	}
	switch c.DeliveryTransport {
	case TransportKafka, TransportRedis:
	default:
		return fmt.Errorf("DELIVERY_TRANSPORT must be kafka|redis, got %q", c.DeliveryTransport)
	}
	if c.InstanceID == "" {
		return fmt.Errorf("INSTANCE_ID must be set")
	}
	return nil
}

func env(key, def string) string {
	if v, ok := os.LookupEnv(key); ok && v != "" {
		return v
	}
	return def
}

func envInt(key string, def int) int {
	if v, err := strconv.Atoi(os.Getenv(key)); err == nil {
		return v
	}
	return def
}

func envBool(key string, def bool) bool {
	if v, err := strconv.ParseBool(os.Getenv(key)); err == nil {
		return v
	}
	return def
}

func envDuration(key string, def time.Duration) time.Duration {
	if v, err := time.ParseDuration(os.Getenv(key)); err == nil {
		return v
	}
	return def
}
