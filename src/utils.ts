import assert from "assert";
import { Decimal } from "decimal.js";
import { Events, MessageFlags, type Message, type PartialMessage } from "discord.js";
import { createLogger } from "@app/sentry";

export const round = (number: number, precision = 2) => {
	return parseFloat(new Decimal(number).toFixed(precision));
};

export const random = (low: number, high: number) => {
	if (low === high) return low;
	return (Math.random() * (high - low + 1) + low) | 0;
};

export const arr2obj = <T>(a1: (string | number)[], a2: T[]): Record<string, T> => {
	assert(a1.length === a2.length, `Array length mismatch: ${a1.length} !== ${a2.length}`);
	const out: Record<string, T> = {};
	for (let i = 0; i < a1.length; i++) {
		out[a1[i]] = a2[i];
	}
	return out;
};

export const enumStringKeys = <T extends object>(e: T) => {
	return Object.keys(e).filter(value => isNaN(Number(value))) as (keyof T)[];
};

// Pull the canonical `og:url` out of an HTML document. Embed proxies (facebed,
// vxbilibili) resolve links to a tracking-free canonical URL and expose it here,
// so this is how we recover the "clean" original link. Handles both attribute
// orders (`property` before or after `content`). Returns null if absent.
export const extractOgUrl = (html: string): string | null => {
	const match =
		/<meta[^>]*\bproperty=["']?og:url["']?[^>]*\bcontent=["']([^"']+)["']/i.exec(html) ??
		/<meta[^>]*\bcontent=["']([^"']+)["'][^>]*\bproperty=["']?og:url["']?/i.exec(html);
	return match ? match[1] : null;
};

const suppressLogger = createLogger({
	name: "suppressEmbeds",
	minLevel: Bun.env.NODE_ENV === "production" ? 3 : 0
});

const SUPPRESS_WATCH_MS = 30 * 1000;
const SUPPRESS_MAX_RETRIES = 3;

// Discord unfurls links asynchronously and delivers the embed in a later
// MESSAGE_UPDATE. If that update lands after our suppress, the embed comes back,
// so keep watching for a short window and re-apply the flag when it does.
export const suppressEmbeds = async (message: Message) => {
	const client = message.client;
	if (!client) {
		await message.suppressEmbeds(true);
		return;
	}

	let retries = 0;
	const onUpdate = async (_: unknown, updated: Message | PartialMessage) => {
		if (updated.id !== message.id) return;
		if (updated.embeds.length === 0 && updated.flags?.has(MessageFlags.SuppressEmbeds)) return;
		if (++retries > SUPPRESS_MAX_RETRIES) {
			suppressLogger.warn("Embeds keep coming back, giving up", message.id);
			stop();
			return;
		}
		suppressLogger.debug("Embeds reappeared, suppressing again", message.id, retries);
		try {
			await updated.suppressEmbeds(true);
		} catch (e) {
			suppressLogger.error("Failed to re-suppress embeds", e);
			stop();
		}
	};
	const stop = () => {
		clearTimeout(timer);
		client.off(Events.MessageUpdate, onUpdate);
	};
	const timer = setTimeout(stop, SUPPRESS_WATCH_MS);

	// Listen before the first PATCH so an unfurl racing it is not missed.
	client.on(Events.MessageUpdate, onUpdate);
	try {
		await message.suppressEmbeds(true);
		suppressLogger.debug("Suppressed embeds", message.id, "embeds at the time:", message.embeds.length);
	} catch (e) {
		stop();
		throw e;
	}
};

// Use k, m, ... suffixes for numbers
export const num2str = (num: number) => {
	if (num < 1000) return num.toString();
	const exp = Math.floor(Math.log(num) / Math.log(1000));
	return `${(num / Math.pow(1000, exp)).toFixed(1)}${"kMGTPE"[exp - 1]}`;
};
