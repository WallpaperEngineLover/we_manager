// every query asks the main process, a lost network must not hold back what is on the disk
export const queryDefaults = { networkMode: 'always', refetchOnReconnect: true } as const
