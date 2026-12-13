package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strings"
	"time"
)

// Keep the capability and duplicate copy of the result out of the public snapshot.
const deliveryJSON = `SELECT jsonb_build_object(
 'status',d.status,'updated_at',d.updated_at,'attempt',d.attempt,
 'attempts',ARRAY(SELECT to_jsonb(a)-'job_id' FROM delivery_attempts a WHERE job_id=j.id ORDER BY step),
 'result_sha256',encode(sha256(convert_to(j.result,'UTF8')),'hex'),
 'debit',jsonb_build_object('id',l.id,'amount',l.amount,'created_at',l.created_at),
 'receipt',i.receipt,'received_at',i.received_at,'matches',i.result=j.result)
 FROM deliveries d JOIN ledger l ON l.job_id=d.job_id AND l.owner=d.owner
 LEFT JOIN inbox i ON i.job_id=d.job_id WHERE d.job_id=j.id AND d.owner=j.owner`

const recoveryJSON = `SELECT json_build_object(
 'total',count(*),'received',count(i.receipt),'cost',coalesce(-sum(l.amount),0),
 'attention',count(*) FILTER (WHERE d.status IN ('blocked','unconfirmed')),
 'items',ARRAY(SELECT json_build_object('id',x.job_id,'status',x.status,'updated_at',x.updated_at,
  'provider',j.provider,'mode',j.delivery_mode,'prompt',left(j.messages->-1->>'content',100))
  FROM deliveries x JOIN jobs j ON x.job_id=j.id WHERE x.owner=$1 AND j.owner=$1
  ORDER BY (x.status IN ('blocked','unconfirmed')) DESC,x.updated_at DESC LIMIT 20))
 FROM deliveries d JOIN ledger l ON l.job_id=d.job_id AND l.owner=d.owner
 LEFT JOIN inbox i ON i.job_id=d.job_id WHERE d.owner=$1`

func validDelivery(mode string) bool {
	return mode == "inbox" || mode == "offline_once" || mode == "lost_ack"
}

func receipt(w http.ResponseWriter, r *http.Request, uid string) error {
	var data []byte
	err := db.QueryRowContext(r.Context(), `SELECT json_build_object(
 'id',i.receipt,'job_id',i.job_id,'received_at',i.received_at,'result',i.result,
 'sha256',encode(sha256(convert_to(i.result,'UTF8')),'hex'))
 FROM inbox i JOIN deliveries d USING(job_id) WHERE d.owner=$1 AND i.job_id=$2`,
		uid, r.PathValue("id")).Scan(&data)
	if err != nil {
		return err
	}
	return send(w, 200, json.RawMessage(data))
}

func redeliver(w http.ResponseWriter, r *http.Request, uid string) error {
	var in struct {
		Attempt int `json:"attempt"`
	}
	if read(r, &in) != nil || in.Attempt < 1 {
		return invalid
	}
	// Compare the observed attempt so a stale click cannot replay a later failure.
	res, err := db.ExecContext(r.Context(), `UPDATE deliveries SET status='queued',updated_at=now()
 WHERE job_id=$1 AND owner=$2 AND attempt=$3 AND status IN ('blocked','unconfirmed')`,
		r.PathValue("id"), uid, in.Attempt)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		var step int
		if err = db.QueryRowContext(r.Context(), "SELECT attempt FROM deliveries WHERE job_id=$1 AND owner=$2",
			r.PathValue("id"), uid).Scan(&step); err != nil {
			return err
		}
		return conflict
	}
	return getJob(w, r, uid)
}

func deliverResults() {
	c := singleton(91720)
	defer c.Close()
	wake := listen("ut_deliveries")
	defer wake.Close()
	_, err := c.ExecContext(ctx, `WITH interrupted AS (
 UPDATE deliveries SET status='unconfirmed',updated_at=now() WHERE status='sending' RETURNING job_id,attempt)
 UPDATE delivery_attempts a SET status='unconfirmed',updated_at=now(),
 reason='Worker berhenti sebelum konfirmasi. Kirim ulang dengan ID yang sama.'
 FROM interrupted x WHERE a.job_id=x.job_id AND a.step=x.attempt`)
	if err != nil {
		log.Fatal(err)
	}
	for {
		err = deliverOne(c)
		if errors.Is(err, sql.ErrNoRows) {
			waitForWork(wake)
		} else if err != nil {
			log.Fatal(err)
		}
	}
}

func deliverOne(c *sql.Conn) error {
	var id, result, secret string
	var step int
	err := c.QueryRowContext(ctx, `WITH claimed AS (
 UPDATE deliveries SET status='sending',attempt=attempt+1,updated_at=now()
 WHERE job_id=(SELECT job_id FROM deliveries WHERE status='queued'
 ORDER BY updated_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING job_id,attempt,secret),
 started AS (INSERT INTO delivery_attempts(job_id,step) SELECT job_id,attempt FROM claimed)
 SELECT j.id,j.result,c.secret,c.attempt FROM claimed c JOIN jobs j ON j.id=c.job_id`).Scan(&id, &result, &secret, &step)
	if err != nil {
		return err
	}
	status, code, reason := postResult(id, result, secret)
	_, err = c.ExecContext(ctx, `WITH finished AS (
 UPDATE deliveries SET status=$3,updated_at=now()
 WHERE job_id=$1 AND attempt=$2 AND status='sending' RETURNING job_id)
 UPDATE delivery_attempts SET status=$3,http_status=nullif($4::integer,0),reason=$5,updated_at=now()
 WHERE job_id IN (SELECT job_id FROM finished) AND step=$2`, id, step, status, code, reason)
	return err
}

// One logged attempt per HTTP exchange, including when the receiver closes without an ACK.
var inboxClient = &http.Client{
	Timeout: 4 * time.Second, CheckRedirect: noRedirect,
	Transport: &http.Transport{DisableKeepAlives: true},
}

type acknowledgement struct {
	Job     string `json:"job_id"`
	Receipt string `json:"receipt"`
	Digest  string `json:"sha256"`
}

func postResult(id, result, secret string) (string, int, string) {
	req, err := http.NewRequest("POST", "http://inbox:8788/results", strings.NewReader(result))
	if err != nil {
		return "blocked", 0, "Periksa konfigurasi penerima."
	}
	req.Header.Set("Idempotency-Key", id)
	req.Header.Set("Authorization", "Bearer "+secret)
	req.Header.Set("Content-Type", "text/plain; charset=utf-8")
	resp, err := inboxClient.Do(req)
	if err != nil {
		return "unconfirmed", 0, "Penerima belum mengonfirmasi pengiriman."
	}
	defer resp.Body.Close()
	code := resp.StatusCode
	if code == http.StatusServiceUnavailable {
		return "blocked", code, "Kotak masuk belum tersedia. Hasil tersimpan di Uptrail."
	}
	var ack acknowledgement
	if (code == 200 || code == 201) && json.NewDecoder(io.LimitReader(resp.Body, 1024)).Decode(&ack) == nil &&
		ack.Job == id && ack.Digest == hash(result) && ack.Receipt != "" {
		if code == 200 {
			return "delivered", code, "Penerima mengenali ID job dan mengembalikan tanda terima yang sama."
		}
		return "delivered", code, "Penerima menyimpan hasil dan mengonfirmasi isinya."
	}
	return "unconfirmed", code, "Konfirmasi tidak valid. Periksa tanda terima sebelum mengirim ulang."
}
