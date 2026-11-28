// Package objectstore wraps an S3-compatible service. Clients transfer blobs
// directly with short-lived signed requests; the backend never proxies them.
package objectstore

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/cors"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

// ErrObjectNotFound means no object exists under the key.
var ErrObjectNotFound = errors.New("object not found")

type Config struct {
	// Endpoint is how the backend reaches the store, e.g. http://objectstore:8333.
	Endpoint string
	// PublicEndpoint is how CLIENTS reach it. Signatures cover the host, so
	// URLs must be signed for this address and cannot be rewritten afterwards.
	PublicEndpoint string
	AccessKey      string
	SecretKey      string
	Bucket         string
	Region         string
	CORSOrigins    []string
}

type S3 struct {
	internal, public *minio.Client
	bucket, region   string
	origins          []string
}

func client(endpoint string, c Config) (*minio.Client, error) {
	u, err := url.Parse(endpoint)
	if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") || strings.Trim(u.Path, "/") != "" {
		return nil, fmt.Errorf("S3 endpoint must look like http(s)://host[:port]")
	}
	// A fixed region keeps presigning offline (no bucket-location request).
	return minio.New(u.Host, &minio.Options{
		Creds:        credentials.NewStaticV4(c.AccessKey, c.SecretKey, ""),
		Secure:       u.Scheme == "https",
		Region:       c.Region,
		BucketLookup: minio.BucketLookupPath,
	})
}

func New(c Config) (*S3, error) {
	in, err := client(c.Endpoint, c)
	if err != nil {
		return nil, err
	}
	pub, err := client(c.PublicEndpoint, c)
	if err != nil {
		return nil, err
	}
	return &S3{internal: in, public: pub, bucket: c.Bucket, region: c.Region, origins: c.CORSOrigins}, nil
}

// EnsureBucket creates the private bucket if missing and applies the browser
// CORS rule. Without that rule a browser cannot read the upload response.
func (s *S3) EnsureBucket(ctx context.Context) error {
	exists, err := s.internal.BucketExists(ctx, s.bucket)
	if err != nil {
		return fmt.Errorf("check bucket: %w", err)
	}
	if !exists {
		if err := s.internal.MakeBucket(ctx, s.bucket, minio.MakeBucketOptions{Region: s.region}); err != nil {
			// Another instance may have created it concurrently.
			if again, checkErr := s.internal.BucketExists(ctx, s.bucket); checkErr != nil || !again {
				return fmt.Errorf("create bucket: %w", err)
			}
		}
	}
	if len(s.origins) == 0 {
		return nil
	}
	rule := cors.Rule{AllowedOrigin: s.origins, AllowedMethod: []string{"GET", "POST"}, AllowedHeader: []string{"*"}}
	if err := s.internal.SetBucketCors(ctx, s.bucket, cors.NewConfig([]cors.Rule{rule})); err != nil {
		return fmt.Errorf("set bucket CORS: %w", err)
	}
	return nil
}

// PresignUpload returns a form POST bound to one key and an EXACT size.
func (s *S3) PresignUpload(ctx context.Context, key string, size int64, ttl time.Duration) (string, map[string]string, error) {
	p := minio.NewPostPolicy()
	if err := errors.Join(p.SetBucket(s.bucket), p.SetKey(key),
		p.SetExpires(time.Now().UTC().Add(ttl)), p.SetContentLengthRange(size, size)); err != nil {
		return "", nil, err
	}
	u, fields, err := s.public.PresignedPostPolicy(ctx, p)
	if err != nil {
		return "", nil, err
	}
	return u.String(), fields, nil
}

func (s *S3) PresignDownload(ctx context.Context, key string, ttl time.Duration) (string, error) {
	u, err := s.public.PresignedGetObject(ctx, s.bucket, key, ttl, nil)
	if err != nil {
		return "", err
	}
	return u.String(), nil
}

// Size returns the stored object size, or ErrObjectNotFound.
func (s *S3) Size(ctx context.Context, key string) (int64, error) {
	info, err := s.internal.StatObject(ctx, s.bucket, key, minio.StatObjectOptions{})
	if err != nil {
		if minio.ToErrorResponse(err).Code == "NoSuchKey" {
			return 0, ErrObjectNotFound
		}
		return 0, err
	}
	return info.Size, nil
}

// Delete is idempotent: removing a missing object succeeds.
func (s *S3) Delete(ctx context.Context, key string) error {
	return s.internal.RemoveObject(ctx, s.bucket, key, minio.RemoveObjectOptions{})
}
