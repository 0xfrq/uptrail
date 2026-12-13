package main

import (
	"database/sql"
	"errors"
	"io"
	"log"
	"net/http"
	"strings"
	"time"
)

// This demo receiver has no public port. A job-scoped token authorizes only its stored result.
func inboxServer() {
	db.SetMaxOpenConns(2)
	mux := http.NewServeMux()
	mux.HandleFunc("POST /results", func(w http.ResponseWriter, r *http.Request) {
		if err := acceptResult(w, r); err != nil {
			fail(w, err)
		}
	})
	s := &http.Server{Addr: ":8788", Handler: mux, ReadTimeout: 4 * time.Second, WriteTimeout: 4 * time.Second}
	log.Fatal(s.ListenAndServe())
}

func acceptResult(w http.ResponseWriter, r *http.Request) error {
	id := r.Header.Get("Idempotency-Key")
	secret, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || len(secret) != 64 || id == "" {
		return denied
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 262144))
	if err != nil || len(data) == 0 {
		return invalid
	}
	var mode string
	var step int
	var matches bool
	err = db.QueryRowContext(r.Context(), `SELECT j.delivery_mode,d.attempt,j.result=$3
 FROM deliveries d JOIN jobs j ON j.id=d.job_id WHERE d.job_id=$1 AND d.secret=$2
 AND d.status='sending' AND j.status='succeeded'`, id, secret, string(data)).Scan(&mode, &step, &matches)
	if err != nil {
		return err
	}
	if !matches {
		return conflict
	}
	if mode == "offline_once" && step == 1 {
		return problem{503, "offline", "Penerima uji sedang berhenti."}
	}
	ack := acknowledgement{Job: id, Digest: hash(string(data))}
	err = db.QueryRowContext(r.Context(), `INSERT INTO inbox(job_id,receipt,result) VALUES($1,$2,$3)
 ON CONFLICT(job_id) DO NOTHING RETURNING receipt`, id, "rcp_"+token(12), string(data)).Scan(&ack.Receipt)
	if errors.Is(err, sql.ErrNoRows) {
		if err = db.QueryRowContext(r.Context(), "SELECT receipt FROM inbox WHERE job_id=$1 AND result=$2", id, string(data)).Scan(&ack.Receipt); err != nil {
			return err
		}
		return send(w, 200, ack)
	}
	if err != nil {
		return err
	}
	if mode == "lost_ack" && step == 1 {
		// The insert has committed. Close the connection before sending a single byte.
		panic(http.ErrAbortHandler)
	}
	return send(w, 201, ack)
}
