package main

import (
	"encoding/json"
	"net/http"
	"strings"
)

func requireOperator(r *http.Request, uid string) error {
	var allowed bool
	if err := db.QueryRowContext(r.Context(), "SELECT operator FROM accounts WHERE id=$1", uid).Scan(&allowed); err != nil {
		return err
	}
	if !allowed {
		return missing
	}
	return nil
}

func listReviews(w http.ResponseWriter, r *http.Request, uid string) error {
	if err := requireOperator(r, uid); err != nil {
		return err
	}
	var raw []byte
	err := db.QueryRowContext(r.Context(), `SELECT json_build_object(
 'total',(SELECT count(*) FROM jobs WHERE status='review'),
 'jobs',ARRAY(SELECT json_build_object('id',j.id,'model',j.model,'price',j.price,
  'reason',j.reason,'updated_at',j.updated_at,'can_retry',j.mode=$1,
  'attempts',ARRAY(SELECT json_build_object('provider',a.provider,'status',a.status,
   'reason',a.reason,'step',a.step,'updated_at',a.updated_at)
   FROM attempts a WHERE a.job_id=j.id ORDER BY a.step))
  FROM jobs j WHERE status='review' ORDER BY updated_at,id LIMIT 25),
 'recent',ARRAY(SELECT to_jsonb(r)-'actor' FROM job_reviews r ORDER BY created_at DESC,job_id LIMIT 10))`, aiMode).Scan(&raw)
	if err != nil {
		return err
	}
	return send(w, 200, json.RawMessage(raw))
}

func reviewJob(w http.ResponseWriter, r *http.Request, uid string) error {
	if err := requireOperator(r, uid); err != nil {
		return err
	}
	var in struct{ Action, Note string }
	if read(r, &in) != nil {
		return invalid
	}
	note := strings.TrimSpace(in.Note)
	if note == "" || len(note) > 400 || strings.ContainsRune(note, 0) {
		return problem{400, "review_note", "Isi alasan keputusan dalam 1–400 byte."}
	}
	id := r.PathValue("id")
	switch in.Action {
	case "confirm_failed":
		if err := confirmFailure(id, uid, note); err != nil {
			return err
		}
		return send(w, 200, M{"job_id": id, "status": "failed"})
	case "retry":
		next, err := rerun("", id, uid, note)
		if err != nil {
			return err
		}
		return send(w, 200, M{"job_id": id, "replacement": next, "status": "replaced"})
	default:
		return invalid
	}
}
