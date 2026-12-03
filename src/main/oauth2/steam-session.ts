// SPDX-FileCopyrightText: 2026 The BAR Lobby Authors
//
// SPDX-License-Identifier: MIT

import { type AccessTokenResponse, exchangeSteamTicket, TokenRequestError } from "@main/oauth2/oauth2";
import { steamService } from "@main/services/steam.service";
import { logger } from "@main/utils/logger";

const log = logger("steam-session.ts");

async function exchangeOnce(): Promise<AccessTokenResponse> {
    let ticket: Awaited<ReturnType<typeof steamService.getWebApiTicket>>;
    try {
        ticket = await steamService.getWebApiTicket();
    } catch (error) {
        throw new TokenRequestError("steam_unavailable", `No Steam ticket: ${error instanceof Error ? error.message : String(error)}`);
    }

    // Once the server has checked it, or failed to, the ticket has no further use.
    try {
        return await exchangeSteamTicket(ticket.hex);
    } finally {
        ticket.cancel();
    }
}

/**
 * An access token for whoever is signed in to Steam. A ticket the server refuses may only have been too new
 * for Steam's Web API to know yet, so a second, new ticket is tried once.
 */
export async function acquireSteamAccessToken(): Promise<AccessTokenResponse> {
    try {
        return await exchangeOnce();
    } catch (error) {
        if (!(error instanceof TokenRequestError) || error.kind !== "steam_rejected") throw error;
        log.warn(`The server refused the Steam ticket, trying once more with a new one: ${error.message}`);

        return exchangeOnce();
    }
}
