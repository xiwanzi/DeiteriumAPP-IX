package config

import (
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"strings"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

type BackupAgent struct {
	ID          string `json:"id"`
	Host        string `json:"hostKind"`
	TokenSHA256 string `json:"tokenSha256"`
}

func (c Config) validateBackupAgents() error {
	hosts := map[string]bool{}
	ids := map[string]bool{}
	for _, agent := range c.BackupAgents {
		hash, err := hex.DecodeString(agent.TokenSHA256)
		if !NodeID.MatchString(agent.ID) || ids[agent.ID] ||
			(agent.Host != "linux" && agent.Host != "windows") || hosts[agent.Host] ||
			err != nil || len(hash) != 32 || agent.TokenSHA256 != strings.ToLower(agent.TokenSHA256) {
			return errors.New("invalid or duplicate backup agent")
		}
		ids[agent.ID], hosts[agent.Host] = true, true
		for _, node := range c.Nodes {
			if node.TokenSHA256 == agent.TokenSHA256 {
				return errors.New("backup agents require separate credentials")
			}
		}
		for _, other := range c.BackupAgents {
			if other.ID != agent.ID && other.TokenSHA256 == agent.TokenSHA256 {
				return errors.New("backup agents require distinct credentials")
			}
		}
	}
	return nil
}

func (c Config) AuthenticateBackupAgent(id, token string) (BackupAgent, bool) {
	if len(token) < 24 || len(token) > 256 {
		return BackupAgent{}, false
	}
	actual := store.Digest([]byte(token))
	for _, agent := range c.BackupAgents {
		if agent.ID == id && subtle.ConstantTimeCompare([]byte(agent.TokenSHA256), []byte(actual)) == 1 {
			return agent, true
		}
	}
	return BackupAgent{}, false
}

func (c Config) BackupAgentForHost(host string) (BackupAgent, bool) {
	for _, agent := range c.BackupAgents {
		if agent.Host == host {
			return agent, true
		}
	}
	return BackupAgent{}, false
}
