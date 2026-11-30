import { createLogger } from "@app/sentry";
import type { Message, PartialMessage } from "discord.js";
import { Events, MessageFlags } from "discord.js";

const logger = createLogger({
	name: "EmbedSuppressor",
	minLevel: Bun.env.NODE_ENV === "production" ? 3 : 0
});

// Discord unfurls links asynchronously and delivers the embed in a later
// MESSAGE_UPDATE. If that update lands after our suppress, the embed comes back,
// so keep watching for a short window and re-apply the flag when it does.
export class EmbedSuppressor {
	public static readonly WATCH_MS = 30 * 1000;
	public static readonly MAX_RETRIES = 3;

	private message: Message;
	private retries = 0;
	private timer?: ReturnType<typeof setTimeout>;

	public constructor(message: Message) {
		this.message = message;
	}

	public async suppress() {
		this.timer = setTimeout(this.stop, EmbedSuppressor.WATCH_MS);

		// Listen before the first PATCH so an unfurl racing it is not missed.
		this.message.client.on(Events.MessageUpdate, this.onUpdate);
		try {
			await this.message.suppressEmbeds(true);
			logger.debug("Suppressed embeds", this.message.id, "embeds at the time:", this.message.embeds.length);
		} catch (e) {
			this.stop();
			throw e;
		}
	}

	private onUpdate = async (_: unknown, updated: Message | PartialMessage) => {
		if (updated.id !== this.message.id) return;
		if (updated.embeds.length === 0 && updated.flags?.has(MessageFlags.SuppressEmbeds)) return;

		if (++this.retries > EmbedSuppressor.MAX_RETRIES) {
			logger.warn("Embeds keep coming back, giving up", this.message.id);
			this.stop();
			return;
		}

		logger.debug("Embeds reappeared, suppressing again", this.message.id, this.retries);
		try {
			await updated.suppressEmbeds(true);
		} catch (e) {
			logger.error("Failed to re-suppress embeds", e);
			this.stop();
		}
	};

	private stop = () => {
		clearTimeout(this.timer);
		this.message.client.off(Events.MessageUpdate, this.onUpdate);
	};
}
