// SPDX-FileCopyrightText: 2026 The BAR Lobby Authors
//
// SPDX-License-Identifier: MIT

import { beforeEach, describe, expect, it, vi } from "vitest";

const steam = vi.hoisted(() => ({ getWebApiTicket: vi.fn(), exchange: vi.fn(), cancels: [] as string[] }));

const { TokenRequestError } = vi.hoisted(() => {
    class TokenRequestError extends Error {
        constructor(
            readonly kind: string,
            message: string
        ) {
            super(message);
        }
    }

    return { TokenRequestError };
});

vi.mock("@main/utils/logger", () => ({ logger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock("@main/services/steam.service", () => ({ steamService: { getWebApiTicket: steam.getWebApiTicket } }));
vi.mock("@main/oauth2/oauth2", () => ({ TokenRequestError, exchangeSteamTicket: steam.exchange }));

import { acquireSteamAccessToken } from "@main/oauth2/steam-session";

let tickets = 0;
const ticket = () => {
    const hex = `ticket-${++tickets}`;

    return { hex, cancel: () => steam.cancels.push(hex) };
};

beforeEach(() => {
    tickets = 0;
    steam.cancels = [];
    steam.getWebApiTicket.mockReset().mockImplementation(async () => ticket());
    steam.exchange.mockReset();
});

describe("Steam session", () => {
    it("exchanges a ticket and cancels it afterwards", async () => {
        steam.exchange.mockResolvedValueOnce({ token: "access-1", expiresIn: 1800 });

        await expect(acquireSteamAccessToken()).resolves.toEqual({ token: "access-1", expiresIn: 1800 });

        expect(steam.exchange).toHaveBeenCalledWith("ticket-1");
        expect(steam.cancels).toEqual(["ticket-1"]);
    });

    it("cancels the ticket when the exchange fails", async () => {
        steam.exchange.mockRejectedValueOnce(new TokenRequestError("server", "down"));

        await expect(acquireSteamAccessToken()).rejects.toThrow("down");

        expect(steam.cancels).toEqual(["ticket-1"]);
    });

    it("tries a new ticket once when the server refuses one", async () => {
        steam.exchange.mockRejectedValueOnce(new TokenRequestError("steam_rejected", "invalid ticket")).mockResolvedValueOnce({ token: "access-2", expiresIn: 1800 });

        await expect(acquireSteamAccessToken()).resolves.toEqual({ token: "access-2", expiresIn: 1800 });

        expect(steam.exchange.mock.calls).toEqual([["ticket-1"], ["ticket-2"]]);
        expect(steam.cancels).toEqual(["ticket-1", "ticket-2"]);
    });

    it("gives up after the second refusal", async () => {
        steam.exchange.mockRejectedValue(new TokenRequestError("steam_rejected", "not owned"));

        await expect(acquireSteamAccessToken()).rejects.toMatchObject({ kind: "steam_rejected" });

        expect(steam.exchange).toHaveBeenCalledTimes(2);
    });

    it("reports Steam as unavailable when it can't give a ticket", async () => {
        steam.getWebApiTicket.mockRejectedValueOnce(new Error("Steam is unavailable: init_failed"));

        await expect(acquireSteamAccessToken()).rejects.toMatchObject({ kind: "steam_unavailable" });

        expect(steam.exchange).not.toHaveBeenCalled();
    });
});
