package main

import (
	"bytes"
	"context"
	"crypto/sha512"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const midtransBase = "https://api.sandbox.midtrans.com/v2"

var midtransClient = &http.Client{Timeout: 8 * time.Second, CheckRedirect: noRedirect}
var paymentOrderID = regexp.MustCompile(`^UT-[0-9a-f]{20}$`)
var midtransUnavailable = problem{503, "payment_gateway", "Midtrans Sandbox belum bisa dikonfirmasi. Periksa status lagi sebentar."}

type midtransTransaction struct {
	Order       string `json:"order_id"`
	Reference   string `json:"transaction_id"`
	Gross       string `json:"gross_amount"`
	Currency    string `json:"currency"`
	PaymentType string `json:"payment_type"`
	Status      string `json:"transaction_status"`
	Code        string `json:"status_code"`
	Fraud       string `json:"fraud_status"`
	Signature   string `json:"signature_key"`
	Actions     []struct {
		Name   string `json:"name"`
		Method string `json:"method"`
		URL    string `json:"url"`
	} `json:"actions"`
}

func midtransRequest(ctx context.Context, method, path string, body []byte) (midtransTransaction, error) {
	var out midtransTransaction
	req, err := http.NewRequestWithContext(ctx, method, midtransBase+path, bytes.NewReader(body))
	if err != nil {
		return out, err
	}
	req.SetBasicAuth(os.Getenv("MIDTRANS_SERVER_KEY"), "")
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := midtransClient.Do(req)
	if err != nil {
		return out, midtransUnavailable
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 || json.NewDecoder(io.LimitReader(res.Body, 65536)).Decode(&out) != nil {
		return out, midtransUnavailable
	}
	return out, nil
}

func midtransAmount(value string) (int64, error) {
	whole, decimals, hasDecimal := strings.Cut(value, ".")
	if hasDecimal && decimals != "00" && decimals != "0" {
		return 0, invalid
	}
	for _, c := range whole {
		if c < '0' || c > '9' {
			return 0, invalid
		}
	}
	amount, err := strconv.ParseInt(whole, 10, 64)
	if err != nil || amount <= 0 {
		return 0, invalid
	}
	return amount, nil
}

func (out midtransTransaction) payment(order string) (paymentData, error) {
	amount, err := midtransAmount(out.Gross)
	if err != nil || out.Order != order || out.Reference == "" || out.PaymentType != "qris" || out.Currency != "IDR" {
		return paymentData{}, invalid
	}
	var status string
	switch out.Status {
	case "settlement":
		if out.Code != "200" || out.Fraud != "accept" {
			return paymentData{}, invalid
		}
		status = "completed"
	case "pending":
		status = "pending"
	case "expire":
		status = "expired"
	case "deny", "cancel", "failure":
		status = "failed"
	default:
		return paymentData{}, invalid
	}
	return paymentData{Order: order, Ref: out.Reference, Amount: amount, Currency: "IDR", Status: status}, nil
}

func midtransCharge(ctx context.Context, order string, amount int64) (string, string, error) {
	payload, _ := json.Marshal(M{
		"payment_type":        "qris",
		"transaction_details": M{"order_id": order, "gross_amount": amount},
		"qris":                M{"acquirer": "gopay"},
	})
	reply, err := midtransRequest(ctx, http.MethodPost, "/charge", payload)
	if err != nil {
		return "", "", err
	}
	p, err := reply.payment(order)
	if err != nil || reply.Code != "201" || p.Status != "pending" || p.Amount != amount {
		return "", "", midtransUnavailable
	}
	for _, a := range reply.Actions {
		if (a.Name != "generate-qr-code" && a.Name != "generate-qr-code-v2") || a.Method != "GET" {
			continue
		}
		u, err := url.Parse(a.URL)
		if err == nil && u.Scheme == "https" && u.User == nil &&
			(u.Host == "api.sandbox.midtrans.com" || u.Host == "api.sandbox.veritrans.co.id") &&
			strings.HasSuffix(u.Path, "/qr-code") {
			return p.Ref, a.URL, nil
		}
	}
	return p.Ref, "", midtransUnavailable
}

func (out midtransTransaction) verifiedNotification(key string) bool {
	if key == "" || !paymentOrderID.MatchString(out.Order) || out.Code == "" {
		return false
	}
	got, err := hex.DecodeString(out.Signature)
	expected := sha512.Sum512([]byte(out.Order + out.Code + out.Gross + key))
	return err == nil && subtle.ConstantTimeCompare(got, expected[:]) == 1
}

func midtransStatus(ctx context.Context, order string) (paymentData, error) {
	if !paymentOrderID.MatchString(order) {
		return paymentData{}, invalid
	}
	state, err := midtransRequest(ctx, http.MethodGet, "/"+order+"/status", nil)
	if err != nil {
		return paymentData{}, err
	}
	return state.payment(order)
}

func midtransWebhook(w http.ResponseWriter, r *http.Request, _ string) error {
	if payMode != "midtrans" {
		return missing
	}
	var notice midtransTransaction
	if err := json.NewDecoder(r.Body).Decode(&notice); err != nil {
		return invalid
	}
	if !notice.verifiedNotification(os.Getenv("MIDTRANS_SERVER_KEY")) {
		return denied
	}
	amount, err := midtransAmount(notice.Gross)
	if err != nil || notice.Reference == "" {
		return invalid
	}
	p, err := midtransStatus(r.Context(), notice.Order)
	if err != nil {
		return err
	}
	if p.Ref != notice.Reference || p.Amount != amount {
		return invalid
	}
	if p.Status != "pending" {
		if err := settle(p); err != nil {
			return err
		}
	}
	return send(w, 200, M{"received": true})
}

func checkMidtrans(w http.ResponseWriter, r *http.Request, owner string) error {
	if payMode != "midtrans" {
		return missing
	}
	id := r.PathValue("id")
	var status string
	if err := db.QueryRowContext(r.Context(), "SELECT status FROM payments WHERE id=$1 AND owner=$2 AND mode='midtrans'", id, owner).Scan(&status); err != nil {
		return err
	}
	if status == "pending" {
		p, err := midtransStatus(r.Context(), id)
		if err != nil {
			return err
		}
		if p.Status != "pending" {
			if err := settle(p); err != nil {
				return err
			}
		}
	}
	return getPayment(w, r, owner)
}
