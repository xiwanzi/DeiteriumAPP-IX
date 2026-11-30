package main

import (
	"context"

	"golang.org/x/sys/windows/svc"
)

func runBackupLink(l *link) error {
	service, err := svc.IsWindowsService()
	if err != nil {
		return err
	}
	if !service {
		runLinkConsole(l)
		return nil
	}
	return svc.Run("DeuteriumBackupLink", backupLinkService{link: l})
}

type backupLinkService struct {
	link *link
}

func (s backupLinkService) Execute(_ []string, changes <-chan svc.ChangeRequest, status chan<- svc.Status) (bool, uint32) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan struct{})
	current := svc.Status{State: svc.Running, Accepts: svc.AcceptStop | svc.AcceptShutdown}
	status <- current
	go func() {
		defer close(done)
		s.link.run(ctx)
	}()
	for {
		select {
		case <-done:
			return false, 0
		case command, ok := <-changes:
			if !ok {
				return false, 0
			}
			switch command.Cmd {
			case svc.Interrogate:
				status <- current
			case svc.Stop, svc.Shutdown:
				status <- svc.Status{State: svc.StopPending}
				cancel()
				<-done
				return false, 0
			}
		}
	}
}
