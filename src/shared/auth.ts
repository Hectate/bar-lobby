// SPDX-FileCopyrightText: 2026 The BAR Lobby Authors
//
// SPDX-License-Identifier: MIT

// Why the client isn't signed in. The Steam reasons: Steam can't give a ticket (not running, offline), the
// server has Steam sign-in turned off, or the server refused the ticket. The Steam edition then stays offline.
export type AuthLossReason = "signed-out" | "expired" | "error" | "steam-unavailable" | "steam-disabled" | "steam-rejected";

export interface AuthState {
    authenticated: boolean;
    reason?: AuthLossReason;
}

/**
 * Something the renderer does after signing in and before going online, in the order given. The list is nearly
 * empty for now. It is where policy steps go once the server decides on them, such as accepting the terms, before
 * or after the account is created, and offering to link an existing account. `noop` only shows the runner works:
 * dev mode adds it to every Steam sign-in.
 */
export type BeforeOnlineStep = { kind: "noop" };

export interface SignInResult {
    steps: BeforeOnlineStep[];
}
