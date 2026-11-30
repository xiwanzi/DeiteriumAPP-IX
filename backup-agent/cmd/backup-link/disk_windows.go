package main

import "golang.org/x/sys/windows"

func diskUsage(root string) (int64, int64) {
	path, err := windows.UTF16PtrFromString(root)
	if err != nil {
		return 0, 0
	}
	var total, free uint64
	if windows.GetDiskFreeSpaceEx(path, &free, &total, nil) != nil {
		return 0, 0
	}
	return int64(total), int64(free)
}
