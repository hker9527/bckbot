import { describe, it, expect, mock } from "bun:test";
import { EventEmitter } from "events";
import { Events, MessageFlags, MessageFlagsBitField, type Message } from "discord.js";
import { suppressEmbeds } from "@app/utils";

const makeMessage = (client: EventEmitter) => ({
	id: "msg-1",
	client,
	embeds: [],
	flags: new MessageFlagsBitField(),
	suppressEmbeds: mock(async () => {})
}) as unknown as Message;

const update = (id: string, embeds: unknown[], suppressed: boolean) => ({
	id,
	embeds,
	flags: new MessageFlagsBitField(suppressed ? MessageFlags.SuppressEmbeds : 0),
	suppressEmbeds: mock(async () => {})
});

describe("suppressEmbeds", () => {
	it("re-suppresses when a late unfurl brings the embed back", async () => {
		const client = new EventEmitter();
		const msg = makeMessage(client);
		await suppressEmbeds(msg);
		expect(msg.suppressEmbeds).toHaveBeenCalledTimes(1);

		const late = update("msg-1", [{ url: "https://x.com/a/status/1" }], false);
		client.emit(Events.MessageUpdate, msg, late);
		await Promise.resolve();
		expect(late.suppressEmbeds).toHaveBeenCalledTimes(1);
	});

	it("ignores updates for other messages and already-suppressed ones", async () => {
		const client = new EventEmitter();
		await suppressEmbeds(makeMessage(client));

		const other = update("msg-2", [{}], false);
		const clean = update("msg-1", [], true);
		client.emit(Events.MessageUpdate, null, other);
		client.emit(Events.MessageUpdate, null, clean);
		await Promise.resolve();
		expect(other.suppressEmbeds).not.toHaveBeenCalled();
		expect(clean.suppressEmbeds).not.toHaveBeenCalled();
	});

	it("caps retries and then stops listening", async () => {
		const client = new EventEmitter();
		await suppressEmbeds(makeMessage(client));

		const stubborn = update("msg-1", [{}], false);
		for (let i = 0; i < 5; i++) {
			client.emit(Events.MessageUpdate, null, stubborn);
			await Promise.resolve();
		}
		expect(stubborn.suppressEmbeds).toHaveBeenCalledTimes(3);
		expect(client.listenerCount(Events.MessageUpdate)).toBe(0);
	});

	it("stops listening if the first suppress fails", async () => {
		const client = new EventEmitter();
		const msg = makeMessage(client);
		(msg.suppressEmbeds as ReturnType<typeof mock>).mockImplementation(async () => {
			throw new Error("Missing Permissions");
		});
		await expect(suppressEmbeds(msg)).rejects.toThrow("Missing Permissions");
		expect(client.listenerCount(Events.MessageUpdate)).toBe(0);
	});
});
