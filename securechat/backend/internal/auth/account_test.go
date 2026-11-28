package auth

import (
	"context"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"
)

func TestRecoveryCodeIsSixDigitsAndHashed(t *testing.T) {
	s := &Service{passwordSlots: make(chan struct{}, 2)}
	code, hash, err := s.newRecoveryCode(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if n, ok := normalizeRecoveryCode(code); !ok || n != code {
		t.Fatalf("code %q is not 6 digits", code)
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), preparedRecovery(code)) != nil {
		t.Fatal("hash does not match code")
	}
	if cost, _ := bcrypt.Cost([]byte(hash)); cost != 12 {
		t.Fatalf("bcrypt cost %d", cost)
	}
}

func TestNormalizeRecoveryCode(t *testing.T) {
	for _, typed := range []string{"012345", "012 345", "012-345", " 0 1 2 3 4 5 "} {
		if n, ok := normalizeRecoveryCode(typed); !ok || n != "012345" {
			t.Fatalf("%q -> %q %v", typed, n, ok)
		}
	}
	for _, bad := range []string{"", "12345", "1234567", "12a456", "１２３４５６", "000000000000000000000000000000000"} {
		if _, ok := normalizeRecoveryCode(bad); ok {
			t.Fatalf("%q accepted", bad)
		}
	}
}

func TestRecoveryLockSchedule(t *testing.T) {
	want := map[int]time.Duration{1: 0, 4: 0, 5: 15 * time.Minute, 6: 0, 10: time.Hour, 15: 24 * time.Hour}
	for failures, d := range want {
		if got := recoveryLock(failures); got != d {
			t.Fatalf("failures %d: lock %v want %v", failures, got, d)
		}
	}
}
