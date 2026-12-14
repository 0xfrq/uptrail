package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"
)

const alias = "trail-text"
const price = 500
const jobJSON = `(to_jsonb(j)-'owner'-'idem'-'payload_hash') || jsonb_build_object(
 'mode',CASE WHEN j.mode='opencode' THEN 'coding' ELSE j.mode END,
 'attempts',ARRAY(SELECT to_jsonb(a)-'job_id' FROM attempts a WHERE job_id=j.id ORDER BY step),
 'delivery',CASE WHEN j.delivery_mode<>'' THEN (` + deliveryJSON + `) END,
 'next_id',(SELECT id FROM jobs WHERE previous=j.id))`

var insufficient = problem{402, "insufficient_balance", "Saldo tersedia kurang. Isi saldo dulu untuk menjalankan AI."}

type message struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}
type input struct {
	Model    string    `json:"model"`
	Messages []message `json:"messages"`
	Scenario string    `json:"scenario,omitempty"`
	Stream   bool      `json:"stream,omitempty"`
	Delivery string    `json:"delivery,omitempty"`
}

func models(w http.ResponseWriter, r *http.Request, _ string) error {
	return send(w, 200, M{"object": "list", "data": catalog()})
}
func submit(w http.ResponseWriter, r *http.Request, uid string) error {
	var in input
	if read(r, &in) != nil || in.Stream || !validModel(in.Model) || len(in.Messages) == 0 || len(in.Messages) > 16 {
		return problem{400, "invalid_input", "Pilih model yang tersedia dan kirim 1–16 pesan teks tanpa streaming."}
	}
	for _, m := range in.Messages {
		if (m.Role != "user" && m.Role != "system" && m.Role != "assistant") || strings.TrimSpace(m.Content) == "" || len(m.Content) > 4000 || strings.ContainsRune(m.Content, 0) {
			return invalid
		}
	}
	if in.Messages[len(in.Messages)-1].Role != "user" {
		return invalid
	}
	if in.Scenario == "" {
		in.Scenario = "normal"
	}
	if in.Scenario != "normal" && (aiMode == "openai" || (in.Scenario != "fallback" && in.Scenario != "fail" && in.Scenario != "timeout")) {
		return invalid
	}
	sync := r.URL.Path == "/v1/chat/completions"
	if in.Delivery != "" && (sync || !validDelivery(in.Delivery)) {
		return problem{400, "invalid_input", "Gunakan kotak masuk Uptrail melalui /api/jobs."}
	}
	key := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if key == "" && sync {
		key = token(16)
	}
	if key == "" || len(key) > 128 {
		return problem{400, "invalid_input", "Kirim Idempotency-Key sepanjang 1–128 karakter."}
	}
	id, err := reserve(uid, key, in)
	if err != nil {
		return err
	}
	w.Header().Set("X-Uptrail-Job", id)
	r.SetPathValue("id", id)
	if !sync {
		return getJob(w, r, uid)
	}
	timer := time.NewTimer(20 * time.Second)
	defer timer.Stop()
	for {
		var status, result, provider, category, reason, mode string
		var created time.Time
		var cost int
		err = db.QueryRow("SELECT status,result,provider,category,reason,created_at,cost,mode FROM jobs WHERE id=$1 AND owner=$2", id, uid).Scan(&status, &result, &provider, &category, &reason, &created, &cost, &mode)
		if err != nil {
			return err
		}
		switch status {
		case "succeeded":
			return send(w, 200, M{"id": id, "object": "chat.completion", "created": created.Unix(), "model": in.Model, "provider": provider, "cost_idr": cost, "mode": publicMode(mode),
				"choices": []M{{"index": 0, "finish_reason": "stop", "message": message{"assistant", result}}}})
		case "failed", "review", "replaced":
			return problem{502, category, reason + " ID " + id}
		}
		select {
		case <-r.Context().Done():
			return nil
		case <-timer.C:
			return problem{504, "pending", "Cek GET /api/jobs/" + id + " sebelum mengirim ulang."}
		case <-time.After(160 * time.Millisecond):
		}
	}
}
func getJob(w http.ResponseWriter, r *http.Request, uid string) error {
	var raw []byte
	if err := db.QueryRow("SELECT "+jobJSON+" FROM jobs j WHERE j.owner=$1 AND j.id=$2", uid, r.PathValue("id")).Scan(&raw); err != nil {
		return err
	}
	return send(w, 200, json.RawMessage(raw))
}
func reserve(uid, key string, in input) (string, error) {
	tx, e := db.Begin()
	if e != nil {
		return "", e
	}
	defer tx.Rollback()
	data, _ := json.Marshal(in)
	digest := hash(string(data))
	var available int64
	var grant string
	if e = tx.QueryRow("SELECT balance-reserved,ai_demo_grant FROM accounts WHERE id=$1 FOR UPDATE", uid).Scan(&available, &grant); e != nil {
		return "", e
	}
	var id, got string
	e = tx.QueryRow("SELECT id,payload_hash FROM jobs WHERE owner=$1 AND idem=$2", uid, key).Scan(&id, &got)
	if e == nil {
		if digest != got {
			return "", problem{409, "idempotency_conflict", "Idempotency-Key sudah digunakan untuk input lain."}
		}
		return id, nil
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return "", e
	}
	if available < price {
		return "", insufficient
	}
	if e = useDemoSlot(tx, uid, grant); e != nil {
		return "", e
	}
	id = "job_" + token(12)
	ms, _ := json.Marshal(in.Messages)
	if _, e = tx.Exec("UPDATE accounts SET reserved=reserved+$1 WHERE id=$2", price, uid); e != nil {
		return "", e
	}
	_, e = tx.Exec("INSERT INTO jobs(id,owner,idem,payload_hash,messages,scenario,mode,price,model,delivery_mode) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", id, uid, key, digest, string(ms), in.Scenario, aiMode, price, in.Model, in.Delivery)
	if e != nil {
		return "", e
	}
	return id, tx.Commit()
}
func retry(w http.ResponseWriter, r *http.Request, uid string) error {
	id, e := rerun(uid, r.PathValue("id"), "", "")
	if e != nil {
		return e
	}
	r.SetPathValue("id", id)
	return getJob(w, r, uid)
}

// Only an operator can move a held reservation to a replacement job.
func rerun(uid, old, actor, note string) (string, error) {
	tx, e := db.Begin()
	if e != nil {
		return "", e
	}
	defer tx.Rollback()
	var state, mode string
	var fee int
	operator := actor != ""
	e = tx.QueryRow("SELECT owner,status,price,mode FROM jobs WHERE id=$1 AND (owner=$2 OR $3) FOR UPDATE", old, uid, operator).Scan(&uid, &state, &fee, &mode)
	if e != nil {
		return "", e
	}
	if mode != aiMode {
		return "", conflict
	}
	if (operator && state != "review") || (!operator && state != "failed") {
		return "", conflict
	}
	var available int64
	var grant string
	if e = tx.QueryRow("SELECT balance-reserved,ai_demo_grant FROM accounts WHERE id=$1 FOR UPDATE", uid).Scan(&available, &grant); e != nil {
		return "", e
	}
	if !operator && available < int64(fee) {
		return "", insufficient
	}
	if e = useDemoSlot(tx, uid, grant); e != nil {
		return "", e
	}
	if operator && state == "review" {
		_, e = tx.Exec("UPDATE jobs SET status='replaced',reason='Operator memindahkan cadangan ke job pengganti.',updated_at=now() WHERE id=$1", old)
	} else {
		_, e = tx.Exec("UPDATE accounts SET reserved=reserved+$1 WHERE id=$2", fee, uid)
	}
	if e != nil {
		return "", e
	}
	id := "job_" + token(12)
	var inserted string
	e = tx.QueryRow(`INSERT INTO jobs(id,owner,idem,payload_hash,messages,scenario,mode,price,previous,model,delivery_mode)
 SELECT $1,owner,$2,payload_hash,messages,'normal',mode,price,id,model,delivery_mode FROM jobs WHERE id=$3 ON CONFLICT DO NOTHING RETURNING id`, id, token(16), old).Scan(&inserted)
	if errors.Is(e, sql.ErrNoRows) {
		return "", conflict
	}
	if e != nil {
		return "", e
	}
	if operator {
		if _, e = tx.Exec("INSERT INTO job_reviews(job_id,actor,action,note,replacement) VALUES($1,$2,'retry',$3,$4)",
			old, actor, note, id); e != nil {
			return "", e
		}
	}
	return id, tx.Commit()
}

// Operator has independently verified that the provider did not complete the request.
func confirmFailure(id, actor, note string) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var owner string
	err = tx.QueryRow(`WITH resolved AS (
 UPDATE jobs SET status='failed', reason='Operator mengonfirmasi kegagalan. Saldo sudah dilepas.', updated_at=now()
 WHERE id=$1 AND status='review' RETURNING owner,price)
 UPDATE accounts a SET reserved=reserved-r.price FROM resolved r WHERE a.id=r.owner RETURNING a.id`, id).Scan(&owner)
	if errors.Is(err, sql.ErrNoRows) {
		return conflict
	}
	if err != nil {
		return err
	}
	if _, err = tx.Exec("INSERT INTO job_reviews(job_id,actor,action,note) VALUES($1,$2,'confirm_failed',$3)",
		id, actor, note); err != nil {
		return err
	}
	return tx.Commit()
}
