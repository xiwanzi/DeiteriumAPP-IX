package main

import "golang.org/x/sys/unix"

func diskUsage(root string) (int64, int64) {
	var stats unix.Statfs_t
	if unix.Statfs(root, &stats) != nil {
		return 0, 0
	}
	return int64(stats.Blocks) * stats.Bsize, int64(stats.Bavail) * stats.Bsize
}
