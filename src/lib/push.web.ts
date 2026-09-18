/** The browser build has no push address: the website sends its own web pushes. */
export async function registerForPush(_userId: string): Promise<void> {}
export async function unregisterPush(): Promise<void> {}
