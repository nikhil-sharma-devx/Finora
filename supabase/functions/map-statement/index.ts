// Asks Gemini which column of an unfamiliar bank statement holds the date,
// description and amounts. The app sends only the first rows of the file, with
// account numbers and UPI IDs already masked, and parses every transaction on
// the device using the returned column layout. Gemini never sees the full
// statement and never produces amounts itself.
import { adminClient, json, requireUser } from '../_shared/auth.ts';
import { callGemini } from '../_shared/gemini.ts';

const MAX_ROWS = 30;
const MAX_COLUMNS = 40;
const MAX_CELL_LENGTH = 200;
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';

const nullableIndex = { type: 'INTEGER', nullable: true };

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    found: { type: 'BOOLEAN', description: 'false if the rows are not a transaction statement' },
    headerRowIndex: nullableIndex,
    date: nullableIndex,
    description: nullableIndex,
    debit: nullableIndex,
    credit: nullableIndex,
    amount: nullableIndex,
    drcr: nullableIndex,
    reference: nullableIndex,
    dateOrder: { type: 'STRING', enum: ['DMY', 'MDY', 'YMD'] },
  },
  required: ['found', 'headerRowIndex', 'date', 'description', 'debit', 'credit', 'amount', 'drcr', 'reference', 'dateOrder'],
};

const INSTRUCTIONS = `You map the columns of a bank or UPI-app statement table.
Rows are given as "index: [cells]" (0-based). Identify the header row and the 0-based column index of:
- date: the transaction (not value) date
- description: narration / particulars / details
- debit: money-out amount column, if the statement has separate debit and credit columns
- credit: money-in amount column, if separate
- amount: a single amount column used for both directions (only when there are no separate debit/credit columns)
- drcr: a column saying DR/CR or Debit/Credit for the single amount column
- reference: cheque / UTR / UPI reference number
Use null for anything that does not exist. Never use a balance column as an amount.
dateOrder: DMY for day/month/year (Indian default), MDY or YMD only if the data proves it.
Set found=false if this is not a transaction table. Some values are masked with X.`;

function isStringTable(value: unknown): value is string[][] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= MAX_ROWS &&
    value.every(
      (row) =>
        Array.isArray(row) &&
        row.length <= MAX_COLUMNS &&
        row.every((cell) => typeof cell === 'string' && cell.length <= MAX_CELL_LENGTH),
    )
  );
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const admin = adminClient();
  const user = await requireUser(req, admin);
  if (!user) return json({ error: 'Not signed in' }, 401);

  let rows: unknown;
  try {
    rows = (await req.json())?.rows;
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }
  if (!isStringTable(rows)) {
    return json({ error: `rows must be 1-${MAX_ROWS} rows of at most ${MAX_COLUMNS} short text cells` }, 400);
  }

  const model = Deno.env.get('GEMINI_MODEL') || DEFAULT_MODEL;
  const table = rows.map((row, i) => `${i}: ${JSON.stringify(row)}`).join('\n');
  let response: Response;
  try {
    // The user's own Gemini key first (if they added one), Finora's otherwise.
    ({ response } = await callGemini(
      { admin, userId: user.id, serverKey: Deno.env.get('GEMINI_API_KEY'), fetch },
      `models/${encodeURIComponent(model)}:generateContent`,
      JSON.stringify({
        systemInstruction: { parts: [{ text: INSTRUCTIONS }] },
        contents: [{ role: 'user', parts: [{ text: table }] }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: RESPONSE_SCHEMA, temperature: 0 },
      }),
      AbortSignal.timeout(30_000),
    ));
  } catch (e) {
    if (e instanceof Error && e.message === 'not-configured') return json({ error: 'AI detection is not configured' }, 503);
    console.error('Gemini request failed', { reason: e instanceof Error ? e.name : 'unknown' });
    return json({ error: 'AI detection is unavailable right now. Please try again later.' }, 502);
  }

  if (!response.ok) {
    // Status only: error bodies can quote the (masked) statement rows.
    console.error('Gemini request failed', { status: response.status });
    return json({ error: 'AI detection is unavailable right now. Please try again later.' }, 502);
  }

  const result = await response.json();
  const parts: { text?: string; thought?: boolean }[] = result?.candidates?.[0]?.content?.parts ?? [];
  const text = parts.find((p) => typeof p.text === 'string' && !p.thought)?.text;
  try {
    return json({ mapping: JSON.parse(text ?? '') });
  } catch {
    console.error('Gemini returned unparseable output', { model });
    return json({ error: 'AI detection returned an unexpected answer.' }, 502);
  }
});
