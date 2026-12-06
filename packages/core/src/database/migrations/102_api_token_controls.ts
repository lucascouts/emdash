import type { Kysely } from "kysely";

import { columnExists } from "../dialect-helpers.js";

const TABLE = "_emdash_api_tokens";

/**
 * API token access controls:
 * - `allowed_ips` / `denied_ips`: JSON arrays of IP addresses or CIDR ranges
 *   (null = no restriction).
 * - `previous_token_hash` / `previous_token_expires_at`: after a roll, the
 *   replaced secret keeps working until the grace deadline.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
	for (const column of [
		"allowed_ips",
		"denied_ips",
		"previous_token_hash",
		"previous_token_expires_at",
	]) {
		if (!(await columnExists(db, TABLE, column))) {
			await db.schema.alterTable(TABLE).addColumn(column, "text").execute();
		}
	}

	await db.schema
		.createIndex("idx_api_tokens_previous_token_hash")
		.ifNotExists()
		.on(TABLE)
		.column("previous_token_hash")
		.execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
	await db.schema.dropIndex("idx_api_tokens_previous_token_hash").ifExists().execute();
	for (const column of [
		"previous_token_expires_at",
		"previous_token_hash",
		"denied_ips",
		"allowed_ips",
	]) {
		await db.schema.alterTable(TABLE).dropColumn(column).execute();
	}
}
