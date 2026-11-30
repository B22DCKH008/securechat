// Package httpapi exposes the REST API (contract: api/openapi.yaml) and mounts the
// WebSocket gateway and metrics endpoint.
package httpapi

import (
	"bufio"
	"context"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/prometheus/client_golang/prometheus/promhttp"
	"github.com/securechat/backend/internal/auth"
	"github.com/securechat/backend/internal/domain"
	"github.com/securechat/backend/internal/metrics"
	"github.com/securechat/backend/internal/service/attachments"
	"github.com/securechat/backend/internal/service/keys"
	"github.com/securechat/backend/internal/service/messaging"
	"github.com/securechat/backend/internal/service/users"
)

type Limiter interface {
	Allow(ctx context.Context, scope, subject string) bool
}

// PresenceReader reports whether a user has a live WebSocket connection on any instance.
type PresenceReader interface {
	IsOnline(ctx context.Context, userID uuid.UUID) (bool, error)
}

type Deps struct {
	// Presence is advisory (Redis); nil reports everyone offline.
	Presence PresenceReader
	// Attachments is nil when no object store is configured.
	Attachments *attachments.Service
	Messaging   *messaging.Service
	Keys        *keys.Service
	Users       *users.Service
	Auth        *auth.Service
	Limiter     Limiter
	WS          http.Handler
	DevLogin    func(ctx context.Context, username string) (uuid.UUID, error) // nil = disabled
	Ready       func(ctx context.Context) error
	Log         *slog.Logger
	InstanceID  string
}

type api struct{ Deps }

func NewRouter(d Deps) http.Handler {
	a := &api{d}
	mux := http.NewServeMux()

	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok", "instance": d.InstanceID})
	})
	mux.HandleFunc("GET /readyz", a.readyz)
	mux.Handle("GET /metrics", promhttp.Handler())
	mux.Handle("GET /ws", d.WS)

	if d.DevLogin != nil {
		mux.HandleFunc("POST /v1/auth/dev-login", a.devLogin)
	}
	mux.Handle("POST /v1/auth/register", a.authLimit(http.HandlerFunc(a.register)))
	mux.Handle("POST /v1/auth/login", a.authLimit(http.HandlerFunc(a.login)))
	mux.Handle("POST /v1/auth/refresh", a.authLimit(http.HandlerFunc(a.refresh)))
	mux.Handle("POST /v1/auth/logout", d.Auth.Middleware(http.HandlerFunc(a.logout)))
	mux.Handle("POST /v1/auth/recover", a.authLimit(http.HandlerFunc(a.recover)))
	// Password checks are bcrypt-bound: the auth IP limit applies after the token check.
	mux.Handle("POST /v1/auth/password", d.Auth.Middleware(a.authLimit(http.HandlerFunc(a.changePassword))))
	mux.Handle("POST /v1/auth/recovery-code", d.Auth.Middleware(a.authLimit(http.HandlerFunc(a.newRecoveryCode))))

	authed := func(h http.HandlerFunc) http.Handler { return d.Auth.Middleware(a.rateLimit(h)) }
	mux.Handle("GET /v1/me", authed(a.currentUser))
	mux.Handle("GET /v1/users/{id}/avatar", authed(a.getAvatar))
	mux.Handle("PUT /v1/me/avatar", authed(a.putAvatar))
	mux.Handle("DELETE /v1/me/avatar", authed(a.deleteAvatar))
	mux.Handle("GET /v1/friends", authed(a.listFriends))
	mux.Handle("POST /v1/friends/{userId}", authed(a.requestFriend))
	mux.Handle("POST /v1/friends/{userId}/accept", authed(a.acceptFriend))
	mux.Handle("DELETE /v1/friends/{userId}", authed(a.removeFriend))
	mux.Handle("GET /v1/nicknames", authed(a.listNicknames))
	mux.Handle("PUT /v1/nicknames/{userId}", authed(a.setNickname))
	mux.Handle("GET /v1/backup", authed(a.getKeyBackup))
	mux.Handle("PUT /v1/backup", authed(a.putKeyBackup))
	mux.Handle("DELETE /v1/backup", authed(a.deleteKeyBackup))
	mux.Handle("GET /v1/users/search", authed(a.searchUsers))
	mux.Handle("GET /v1/conversations", authed(a.listConversations))
	mux.Handle("POST /v1/conversations", authed(a.createConversation))
	mux.Handle("POST /v1/conversations/group", authed(a.createGroup))
	mux.Handle("PATCH /v1/conversations/{id}", authed(a.renameGroup))
	mux.Handle("GET /v1/conversations/{id}/avatar", authed(a.getGroupAvatar))
	mux.Handle("PUT /v1/conversations/{id}/avatar", authed(a.putGroupAvatar))
	mux.Handle("DELETE /v1/conversations/{id}/avatar", authed(a.deleteGroupAvatar))
	mux.Handle("GET /v1/conversations/{id}/members", authed(a.listMembers))
	mux.Handle("POST /v1/conversations/{id}/members", authed(a.addMembers))
	mux.Handle("DELETE /v1/conversations/{id}/members/{userId}", authed(a.removeMember))
	mux.Handle("GET /v1/conversations/{id}/join-requests", authed(a.listJoinRequests))
	mux.Handle("POST /v1/conversations/{id}/join-requests/{userId}/approve", authed(a.approveJoinRequest))
	mux.Handle("DELETE /v1/conversations/{id}/join-requests/{userId}", authed(a.declineJoinRequest))
	mux.Handle("PUT /v1/conversations/{id}/join-approval", authed(a.setJoinApproval))
	mux.Handle("GET /v1/conversations/{id}/messages", authed(a.history))
	mux.Handle("POST /v1/conversations/{id}/messages", authed(a.sendMessage))
	mux.Handle("GET /v1/conversations/{id}/presence", authed(a.presence))
	mux.Handle("POST /v1/messages/{id}/receipts", authed(a.receipt))
	mux.Handle("POST /v1/sync", authed(a.sync))
	mux.Handle("POST /v1/conversations/{id}/attachments", authed(a.createAttachment))
	mux.Handle("POST /v1/attachments/{id}/complete", authed(a.completeAttachment))
	mux.Handle("GET /v1/attachments/{id}", authed(a.downloadAttachment))
	mux.Handle("PUT /v1/keys/bundle", authed(a.uploadKeys))
	mux.Handle("GET /v1/keys/status", authed(a.keyStatus))
	mux.Handle("GET /v1/users/lookup", authed(a.lookupUser))
	mux.Handle("GET /v1/users/{id}/devices/{deviceId}/identity", authed(a.peerIdentity))
	mux.Handle("GET /v1/users/{id}/devices/{deviceId}/bundle", authed(a.claimBundle))

	return requestLogger(d.Log, mux)
}

func (a *api) readyz(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if err := a.Ready(ctx); err != nil {
		writeJSON(w, http.StatusServiceUnavailable, errorBody{"not_ready"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ready"})
}

func (a *api) rateLimit(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		uid, _ := auth.UserID(r.Context())
		if !a.Limiter.Allow(r.Context(), "http", uid.String()) {
			metrics.RateLimited.WithLabelValues("http").Inc()
			writeError(w, a.Log, domain.ErrRateLimited)
			return
		}
		next(w, r)
	}
}

// requestLogger logs registered method-specific route templates, never raw paths,
// query strings (WS token), or request bodies (INF3/SC7).
func requestLogger(log *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(sw, r)
		path := "unmatched"
		method, template, ok := strings.Cut(r.Pattern, " ")
		if ok && (method == r.Method || method == http.MethodGet && r.Method == http.MethodHead) {
			path = template
		}
		// Methodless patterns and CONNECT redirect patterns are not trusted route
		// templates: net/http may put a client-controlled redirect path in Pattern.
		if path == "/metrics" || path == "/healthz" {
			return
		}
		log.Info("http", "method", r.Method, "path", path, "status", sw.status, "dur_ms", time.Since(start).Milliseconds())
	})
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (s *statusWriter) WriteHeader(code int) { s.status = code; s.ResponseWriter.WriteHeader(code) }

// Unwrap lets http.ResponseController reach the underlying writer.
func (s *statusWriter) Unwrap() http.ResponseWriter { return s.ResponseWriter }

// Hijack is required for the WebSocket upgrade on /ws.
func (s *statusWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	hj, ok := s.ResponseWriter.(http.Hijacker)
	if !ok {
		return nil, nil, fmt.Errorf("underlying ResponseWriter does not support hijacking")
	}
	s.status = http.StatusSwitchingProtocols
	return hj.Hijack()
}
