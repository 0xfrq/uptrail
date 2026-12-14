package main

import (
	"crypto/subtle"
	"database/sql"
	"errors"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
)

var demoCode = os.Getenv("AI_DEMO_CODE")
var demoPerAccount, demoTotal int

var demoLocked = problem{403, "ai_demo_locked", "Masukkan kode akses demo untuk menjalankan AI."}
var demoLimit = problem{429, "ai_demo_limit", "Jatah AI harian habis. Coba lagi setelah tengah malam UTC."}

const todayUTC = "(now() AT TIME ZONE 'UTC')::date"

func configureDemoQuota() {
	if demoCode == "" {
		return
	}
	if len(demoCode) < 16 || len(demoCode) > 128 || strings.TrimSpace(demoCode) != demoCode {
		log.Fatal("AI_DEMO_CODE must contain 16–128 bytes without outer spaces")
	}
	limit := func(name, fallback string) int {
		value, err := strconv.Atoi(env(name, fallback))
		if err != nil || value < 1 || value > 100000 {
			log.Fatal(name + " must be an integer from 1 to 100000")
		}
		return value
	}
	demoPerAccount = limit("AI_DEMO_ACCOUNT_DAILY", "8")
	demoTotal = limit("AI_DEMO_TOTAL_DAILY", "40")
}

func redeemDemo(w http.ResponseWriter, r *http.Request, owner string) error {
	if demoCode == "" {
		return missing
	}
	var in struct{ Code string }
	if read(r, &in) != nil || len(in.Code) > 128 {
		return invalid
	}
	grant := hash(demoCode)
	if subtle.ConstantTimeCompare([]byte(hash(strings.TrimSpace(in.Code))), []byte(grant)) != 1 {
		return problem{403, "ai_demo_code", "Kode akses demo tidak valid."}
	}
	if _, err := db.ExecContext(r.Context(), "UPDATE accounts SET ai_demo_grant=$2 WHERE id=$1", owner, grant); err != nil {
		return err
	}
	return send(w, 200, M{"redeemed": true})
}

// A new job and both counters commit together. Failed jobs still consume a slot.
func useDemoSlot(tx *sql.Tx, owner, grant string) error {
	if demoCode == "" {
		return nil
	}
	if grant != hash(demoCode) {
		return demoLocked
	}
	take := func(scope string, limit int) error {
		var count int
		err := tx.QueryRow(`INSERT INTO ai_daily_usage(day,scope,used) VALUES(`+todayUTC+`,$1,1)
 ON CONFLICT(day,scope) DO UPDATE SET used=ai_daily_usage.used+1
 WHERE ai_daily_usage.used<$2 RETURNING used`, scope, limit).Scan(&count)
		if errors.Is(err, sql.ErrNoRows) {
			return demoLimit
		}
		return err
	}
	if err := take("global", demoTotal); err != nil {
		return err
	}
	return take("account:"+owner, demoPerAccount)
}
