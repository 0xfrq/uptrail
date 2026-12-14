package main

import (
	"bytes"
	"context"
	"crypto/subtle"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

var demoToken = env("DEMO_WEBHOOK_TOKEN", token(32))
var autoApproveSandbox = os.Getenv("SUMOPOD_SANDBOX_AUTO_APPROVE") == "true"

func sandboxAutoApproval() bool {
	return payMode == "sandbox" && autoApproveSandbox
}

type paymentData struct {
	Order    string `json:"order_id"`
	Ref      string `json:"payment_id"`
	Amount   int64  `json:"amount"`
	Currency string `json:"currency"`
	Status   string `json:"status"`
	Link     string `json:"payment_link_url"`
	ID       string `json:"id"`
}
type event struct {
	paymentData
	Event     string       `json:"event"`
	Type      string       `json:"type"`
	EventType string       `json:"event_type"`
	Data      *paymentData `json:"data"`
}

func noRedirect(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }
func paymentLink(ctx context.Context, id string, amount int64) (string, string, error) {
	if payMode == "midtrans" {
		return midtransCharge(ctx, id, amount)
	}
	if payMode == "demo" {
		base := origin
		if base == "auto" {
			base = ""
		}
		return "sim_" + token(8), base + "/#bayar/" + id, nil
	}
	body, _ := json.Marshal(M{"order_id": id, "amount": amount, "currency": "IDR", "payment_method_type_code": "QRIS"})
	req, _ := http.NewRequestWithContext(ctx, "POST", "https://api-pay-sandbox.sumopod.com/api/v1/payments", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Api-Key", os.Getenv("SUMOPOD_API_KEY"))
	res, err := (&http.Client{Timeout: 8 * time.Second, CheckRedirect: noRedirect}).Do(req)
	if err != nil {
		return "", "", err
	}
	defer res.Body.Close()
	var out event
	if res.StatusCode/100 != 2 || json.NewDecoder(io.LimitReader(res.Body, 65536)).Decode(&out) != nil {
		return "", "", invalid
	}
	p := out.paymentData
	if out.Data != nil {
		p = *out.Data
	}
	if p.Ref == "" {
		p.Ref = p.ID
	}
	u, e := url.Parse(p.Link)
	if e != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil ||
		(p.Order != "" && p.Order != id) || (p.Amount != 0 && p.Amount != amount) ||
		(p.Currency != "" && p.Currency != "IDR") || (sandboxAutoApproval() && p.Ref == "") {
		return "", "", invalid
	}
	return p.Ref, p.Link, nil
}
func pay(w http.ResponseWriter, r *http.Request, uid string) error {
	var in struct{ Amount int64 }
	if read(r, &in) != nil || in.Amount < 1000 || in.Amount > 10000000 {
		return problem{400, "invalid_input", "Masukkan Rp1.000 sampai Rp10.000.000."}
	}
	id := "UT-" + token(10)
	if _, err := db.Exec("INSERT INTO payments(id,owner,amount,mode) VALUES($1,$2,$3,$4)", id, uid, in.Amount, payMode); err != nil {
		return err
	}
	ref, link, e := paymentLink(r.Context(), id, in.Amount)
	if e == nil && sandboxAutoApproval() {
		p := paymentData{Order: id, Ref: ref, Amount: in.Amount, Status: "completed"}
		if err := settlePayment(p, link); err != nil {
			return err
		}
		r.SetPathValue("id", id)
		return getPayment(w, r, uid)
	}
	reason := ""
	if e != nil {
		reason = "Tautan belum terkonfirmasi. Periksa referensi order di sandbox sebelum membuat order baru."
	}
	if _, err := db.Exec(`UPDATE payments SET reference=coalesce(reference,nullif($2,'')),url=nullif($3,''),reason=$4,updated_at=now()
 WHERE id=$1 AND status='pending' AND (reference IS NULL OR reference=$2)`, id, ref, link, reason); err != nil {
		return err
	}
	r.SetPathValue("id", id)
	return getPayment(w, r, uid)
}
func getPayment(w http.ResponseWriter, r *http.Request, uid string) error {
	var out []byte
	if err := db.QueryRow("SELECT to_jsonb(p)-'owner' FROM payments p WHERE id=$1 AND owner=$2", r.PathValue("id"), uid).Scan(&out); err != nil {
		return err
	}
	return send(w, 200, json.RawMessage(out))
}
func simulate(w http.ResponseWriter, r *http.Request, uid string) error {
	if payMode != "demo" {
		return missing
	}
	var p paymentData
	if err := db.QueryRow("SELECT id,reference,amount FROM payments WHERE id=$1 AND owner=$2 AND mode='demo'", r.PathValue("id"), uid).Scan(&p.Order, &p.Ref, &p.Amount); err != nil {
		return err
	}
	p.Currency = "IDR"
	p.Status = "completed"
	raw, _ := json.Marshal(event{Event: "payment.completed", Data: &p})
	req, _ := http.NewRequest("POST", "/webhooks/sumopod", bytes.NewReader(raw))
	req.Header.Set("X-Webhook-Token", demoToken)
	return webhook(w, req, "")
}
func webhook(w http.ResponseWriter, r *http.Request, _ string) error {
	if payMode != "demo" && payMode != "sandbox" {
		return missing
	}
	secret := os.Getenv("SUMOPOD_WEBHOOK_TOKEN")
	if payMode == "demo" {
		secret = demoToken
	}
	if secret == "" || subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Webhook-Token")), []byte(secret)) != 1 {
		return denied
	}
	var msg event
	raw, e := io.ReadAll(r.Body)
	if e != nil || json.Unmarshal(raw, &msg) != nil {
		return invalid
	}
	p := msg.paymentData
	if msg.Data != nil {
		p = *msg.Data
	}
	var kind string
	for _, value := range []string{msg.EventType, msg.Event, msg.Type} {
		if value == "" {
			continue
		}
		if kind != "" && value != kind {
			return invalid
		}
		kind = value
	}
	if payMode == "sandbox" {
		switch kind {
		case "test", "ping", "webhook.test", "webhook.ping", "payment.test", "test.webhook":
			return send(w, 200, M{"received": true, "test": true})
		}
	}
	p.Status = strings.ToLower(p.Status)
	if kind == "payment.completed" && p.Status == "paid" {
		p.Status = "completed"
	}
	if p.Ref == "" || p.Order == "" || p.Amount <= 0 || (p.Currency != "" && p.Currency != "IDR") ||
		(kind != "" && kind != "payment."+p.Status) || (p.Status != "completed" && p.Status != "expired" && p.Status != "failed") {
		return invalid
	}
	if err := settle(p); err != nil {
		return err
	}
	return send(w, 200, M{"received": true})
}
func settle(p paymentData) error {
	return settlePayment(p, "")
}

// Only the server-side checkout response may carry a link for sandbox auto-approval.
func settlePayment(p paymentData, checkout string) error {
	auto := checkout != ""
	if auto && (!sandboxAutoApproval() || p.Status != "completed" || p.Ref == "") {
		return invalid
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var status, owner, ref string
	var amount int64
	err = tx.QueryRow("SELECT status,owner,coalesce(reference,''),amount FROM payments WHERE id=$1 AND mode=$2 FOR UPDATE", p.Order, payMode).Scan(&status, &owner, &ref, &amount)
	if err != nil {
		return err
	}
	if amount != p.Amount || (ref != "" && ref != p.Ref) {
		return invalid
	}
	if status != "pending" {
		if auto && status == "completed" && ref == p.Ref {
			// A verified webhook may have credited the order while checkout was being created.
			if _, err := tx.Exec("UPDATE payments SET url=coalesce(url,$2) WHERE id=$1", p.Order, checkout); err != nil {
				return err
			}
			return tx.Commit()
		}
		return nil
	}
	if _, err = tx.Exec(`UPDATE payments SET status=$2,reference=$3,updated_at=now(),reason='',
 sandbox_auto_approved=$4,url=coalesce(nullif($5,''),url) WHERE id=$1`,
		p.Order, p.Status, p.Ref, auto, checkout); err != nil {
		return err
	}
	if p.Status == "completed" {
		_, err = tx.Exec(`WITH a AS (UPDATE accounts SET balance=balance+$2 WHERE id=$1 RETURNING balance)
 INSERT INTO ledger(owner,amount,balance_after,payment_id) SELECT $1,$2,balance,$3 FROM a`, owner, amount, p.Order)
		if err != nil {
			return err
		}
	}
	return tx.Commit()
}
