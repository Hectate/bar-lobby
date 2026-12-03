// SPDX-FileCopyrightText: 2026 The BAR Lobby Authors
//
// SPDX-License-Identifier: MIT

import fs from "node:fs/promises";
import path from "node:path";
import { type Static, Type } from "@sinclair/typebox";
import { CONFIG_PATH, getProfileConfigPath, getSyncedPath, LOCAL_PROFILE_ID, setProfileId } from "@main/config/app";
import { FileStore } from "@main/json/file-store";
import { profileSettingsSchema } from "@main/json/model/settings";
import { logger } from "@main/utils/logger";

const log = logger("profile.ts");

const profilesSchema = Type.Object({
    // Used when Steam can't say who is playing, such as when it isn't running.
    lastSteamProfile: Type.Optional(Type.String()),
    // Only the first Steam profile on an install starts as a copy of the local one.
    localAdoptedBy: Type.Optional(Type.String()),
});

// Also what makes an id safe as a folder name.
const isSteamId = (id: string | undefined): id is string => id !== undefined && /^\d+$/.test(id);

export function chooseProfile({ steamEdition, steamId, lastSteamProfile }: { steamEdition: boolean; steamId?: string; lastSteamProfile?: string }): string {
    if (!steamEdition) {
        return LOCAL_PROFILE_ID;
    }
    if (isSteamId(steamId)) {
        return steamId;
    }

    return isSteamId(lastSteamProfile) ? lastSteamProfile : LOCAL_PROFILE_ID;
}

const isMissing = (err: unknown) => (err as NodeJS.ErrnoException).code === "ENOENT";

// Undefined when there is no such file.
async function readJson(file: string): Promise<Record<string, unknown> | undefined> {
    try {
        const value = JSON.parse(await fs.readFile(file, "utf-8"));

        return typeof value === "object" && value !== null ? value : {};
    } catch (err) {
        if (isMissing(err)) {
            return undefined;
        }
        log.warn(`Not copying ${file}, which can't be read: ${err instanceof Error ? err.message : String(err)}`);

        return {};
    }
}

/**
 * Copies the local profile's preferences, custom lobby filters and synced files into a Steam profile. Never the
 * stored login, which belongs to the standalone edition. Anything the profile already has is kept, so a copy
 * that failed part way can run again. Says whether the local profile had anything to copy.
 */
export async function adoptLocalProfile(profileId: string): Promise<boolean> {
    let found = false;
    const target = getProfileConfigPath(profileId);
    await fs.mkdir(target, { recursive: true });

    const settingsFile = path.join(target, "settings.json");
    if (!(await fs.stat(settingsFile).catch(() => undefined))) {
        const local = await readJson(path.join(CONFIG_PATH, "settings.json"));
        found ||= local !== undefined;
        const preferences = Object.fromEntries(Object.entries(local ?? {}).filter(([key]) => Object.hasOwn(profileSettingsSchema.properties, key)));
        await new FileStore<typeof profileSettingsSchema>(settingsFile, profileSettingsSchema, preferences as Static<typeof profileSettingsSchema>).init();
    }

    try {
        await fs.copyFile(path.join(CONFIG_PATH, "custom-lobbies.json"), path.join(target, "custom-lobbies.json"), fs.constants.COPYFILE_EXCL);
        found = true;
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "EEXIST") {
            found = true;
        } else if (!isMissing(err)) {
            throw err;
        }
    }

    try {
        await fs.cp(getSyncedPath(LOCAL_PROFILE_ID), getSyncedPath(profileId), { recursive: true, force: false, errorOnExist: false });
        found = true;
    } catch (err) {
        if (!isMissing(err)) {
            throw err;
        }
    }

    return found;
}

/**
 * Fixes the profile for the life of the process, so before anything reads a profile's files. A Steam
 * profile's first run copies the local profile, if no other Steam profile has.
 */
export async function initProfile({ steamEdition, steamId }: { steamEdition: boolean; steamId?: string }): Promise<string> {
    const store = await new FileStore<typeof profilesSchema>(path.join(CONFIG_PATH, "profiles.json"), profilesSchema).init();
    const profileId = chooseProfile({ steamEdition, steamId, lastSteamProfile: store.model.lastSteamProfile });
    setProfileId(profileId);
    log.info(`Using the ${profileId} profile`);
    if (profileId !== steamId) {
        return profileId;
    }

    if (store.model.lastSteamProfile !== profileId) {
        await store.update({ lastSteamProfile: profileId });
    }
    if (store.model.localAdoptedBy === undefined) {
        try {
            const copied = await adoptLocalProfile(profileId);
            await store.update({ localAdoptedBy: profileId });
            log.info(
                copied
                    ? `Copied the ${LOCAL_PROFILE_ID} profile into the ${profileId} profile`
                    : `The ${LOCAL_PROFILE_ID} profile has nothing to copy into the ${profileId} profile, which starts from the defaults`
            );
        } catch (err) {
            log.error(`Could not copy the ${LOCAL_PROFILE_ID} profile into the ${profileId} profile; trying again next run`, err);
        }
    }

    return profileId;
}
