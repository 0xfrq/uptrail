package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"log"
)

// Keep the lock and all worker writes on the same connection. Losing it
// ends this process, so a successor can safely classify unfinished attempts.
func singleton(lock int) *sql.Conn {
	c, e := db.Conn(ctx)
	if e != nil {
		log.Fatal(e)
	}
	if _, e = c.ExecContext(ctx, "SELECT pg_advisory_lock($1)", lock); e != nil {
		log.Fatal(e)
	}
	return c
}
func worker() {
	if aiMode == "opencode" && codingKey() == "" {
		log.Fatal("CODING_API_KEY missing")
	}
	backupName := "Banyu"
	if aiMode == "opencode" {
		backupName = "External backup"
	}
	providers := [2]provider{configured("PRIMARY", "Aruna"), configured("BACKUP", backupName)}
	go deliverResults()
	c := singleton(91718)
	defer c.Close()
	wake := listen("ut_jobs")
	defer wake.Close()
	a := ambiguous()
	_, err := c.ExecContext(ctx, `WITH interrupted AS (
 UPDATE jobs SET status='review',category=$1,reason=$2,updated_at=now()
 WHERE status='processing' RETURNING id)
 UPDATE attempts SET status='review',category=$1,reason=$2,updated_at=now()
 WHERE status='processing' AND job_id IN (SELECT id FROM interrupted)`, a.category, a.reason)
	if err != nil {
		log.Fatal(err)
	}
	log.Printf("AI %s ready", publicMode(aiMode))
	for {
		err = workOne(c, providers)
		if errors.Is(err, sql.ErrNoRows) {
			waitForWork(wake)
			continue
		}
		if err != nil {
			log.Fatal(err)
		}
	}
}
func workOne(c *sql.Conn, providers [2]provider) error {
	tx, e := c.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	var id, scenario, uid, model string
	var raw []byte
	var fee int
	e = tx.QueryRow(`UPDATE jobs SET status='processing',updated_at=now()
 WHERE id=(SELECT id FROM jobs WHERE status='queued' AND mode=$1 ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
 RETURNING id,owner,price,messages,scenario,model`, aiMode).Scan(&id, &uid, &fee, &raw, &scenario, &model)
	if e != nil {
		return e
	}
	var ms []message
	if aiMode == "opencode" {
		providers = goProviders(model, providers[1])
	}
	if e = json.Unmarshal(raw, &ms); e != nil {
		return e
	}
	if _, e = tx.Exec("INSERT INTO attempts(job_id,step,provider) VALUES($1,1,$2)", id, providers[0].name); e != nil {
		return e
	}
	if e = tx.Commit(); e != nil {
		return e
	}
	for i, p := range providers {
		out := p.run(scenario, i+1, ms, id)
		if e = record(c, id, uid, fee, i, providers, out); e != nil {
			return e
		}
		if !out.safe || i == 1 {
			return nil
		}
	}
	return nil
}
func record(c *sql.Conn, id, uid string, fee, i int, ps [2]provider, o outcome) error {
	tx, e := c.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	var ok int
	e = tx.QueryRow("SELECT 1 FROM jobs WHERE id=$1 AND status='processing' FOR UPDATE", id).Scan(&ok)
	if e != nil {
		return e
	}
	_, e = tx.Exec(`UPDATE attempts SET status=$3,category=$4,reason=$5,updated_at=now() WHERE job_id=$1 AND step=$2`, id, i+1, o.status, o.category, o.reason)
	if e != nil {
		return e
	}
	if o.safe && i == 0 {
		_, e = tx.Exec("INSERT INTO attempts(job_id,step,provider) VALUES($1,2,$2)", id, ps[1].name)
		if e != nil {
			return e
		}
		if _, e = tx.Exec("UPDATE jobs SET updated_at=now() WHERE id=$1", id); e != nil {
			return e
		}
		return tx.Commit()
	}
	cost := 0
	served := ""
	switch o.status {
	case "succeeded":
		cost = fee
		served = ps[i].name
		_, e = tx.Exec(`WITH a AS (UPDATE accounts SET reserved=reserved-$1,balance=balance-$1 WHERE id=$2 RETURNING balance)
 INSERT INTO ledger(owner,job_id,amount,balance_after) SELECT $2,$3,-($1::bigint),balance FROM a`, fee, uid, id)
	case "failed":
		_, e = tx.Exec("UPDATE accounts SET reserved=reserved-$1 WHERE id=$2", fee, uid)
		if i == 1 && o.safe {
			o.reason = "Kedua provider tidak tersedia. Saldo sudah dilepas. Jalankan ulang saat siap."
		}
	}
	if e != nil {
		return e
	}
	_, e = tx.Exec(`UPDATE jobs SET status=$2,category=$3,reason=$4,result=$5,cost=$6,provider=$7,updated_at=now() WHERE id=$1`, id, o.status, o.category, o.reason, o.result, cost, served)
	if e != nil {
		return e
	}
	if o.status == "succeeded" {
		_, e = tx.Exec(`INSERT INTO deliveries(job_id,owner,secret)
 SELECT id,owner,$2 FROM jobs WHERE id=$1 AND delivery_mode<>''`, id, token(32))
		if e != nil {
			return e
		}
	}
	return tx.Commit()
}
