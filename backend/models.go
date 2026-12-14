package main

const codingBase = "https://opencode.ai/inference/go/openai/v1"

// Keep the stored queue identifier stable for jobs created by older workers.
func publicMode(mode string) string {
	if mode == "opencode" {
		return "coding"
	}
	return mode
}

type modelSpec struct{ id, label string }

var goModels = []modelSpec{
	{"glm-5.3-flash", "GLM 5.3 Flash"},
	{"mimo-v2.6-flash", "MiMo V2.6 Flash"},
	{"kimi-k3", "Kimi K3"},
	{"minimax-m3.1-flash", "MiniMax M3.1 Flash"},
}

func validModel(id string) bool {
	if id == alias {
		return true
	}
	if aiMode == "opencode" {
		for _, m := range goModels {
			if id == m.id {
				return true
			}
		}
	}
	return false
}
func catalog() []M {
	list := []modelSpec{{alias, "trail-text"}}
	if aiMode == "opencode" {
		list[0].label = "Otomatis"
		list = append(list, goModels...)
	}
	out := make([]M, 0, len(list))
	for _, m := range list {
		out = append(out, M{"id": m.id, "name": m.label, "object": "model", "owned_by": "uptrail", "created": 1790000000, "price_idr": price, "mode": publicMode(aiMode)})
	}
	return out
}
func goProviders(model string, backup provider) [2]provider {
	a, b := 0, 1
	for i, s := range goModels {
		if model == s.id {
			a = i
		}
	}
	if a == 1 {
		b = 0
	}
	route := func(i int) provider {
		m := goModels[i]
		return provider{m.label, codingBase, m.id, codingKey()}
	}
	if model == alias && backup.base != "" {
		return [2]provider{route(a), backup}
	}
	return [2]provider{route(a), route(b)}
}
