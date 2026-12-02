import { makeMigratedDb } from '@/test-utils/sqlite';
import { getTransaction } from '@/db/repository';

import {
  createReimbursement,
  deleteReimbursement,
  listReimbursements,
  markReceived,
  reopenClaim,
  restoreReimbursement,
  updateReimbursement,
} from '../reimbursements-repository';
import { ageLabel, isStale, summarise, type Reimbursement } from '../reimbursements';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
jest.mock('@/db/changes', () => ({ emitLocalChange: jest.fn(), onLocalChange: jest.fn(() => () => {}) }));

const claim = (over: Partial<Reimbursement>): Reimbursement => ({
  id: 'r',
  title: 'Cab',
  amountMinor: 50000,
  claimedOn: '2026-11-01',
  status: 'pending',
  receivedOn: null,
  txId: null,
  note: '',
  ...over,
});

describe('reimbursement helpers', () => {
  it('flags claims pending 30 days or more', () => {
    expect(isStale(claim({ claimedOn: '2026-11-01' }), '2026-12-01')).toBe(true);
    expect(isStale(claim({ claimedOn: '2026-11-02' }), '2026-12-01')).toBe(false);
    expect(isStale(claim({ claimedOn: '2026-01-01', status: 'received' }), '2026-12-01')).toBe(false);
  });

  it('describes how long a claim has been waiting', () => {
    expect(ageLabel(claim({ claimedOn: '2026-12-01' }), '2026-12-01')).toBe('Claimed today');
    expect(ageLabel(claim({ claimedOn: '2026-11-30' }), '2026-12-01')).toBe('Waiting 1 day');
    expect(ageLabel(claim({ claimedOn: '2026-11-21' }), '2026-12-01')).toBe('Waiting 10 days');
  });

  it('totals pending, stale and received claims', () => {
    const s = summarise(
      [
        claim({ amountMinor: 100, claimedOn: '2026-10-01' }),
        claim({ amountMinor: 200, claimedOn: '2026-11-30' }),
        claim({ amountMinor: 400, status: 'received', receivedOn: '2026-11-05' }),
      ],
      '2026-12-01',
    );
    expect(s).toEqual({ pendingMinor: 300, pendingCount: 2, staleMinor: 100, staleCount: 1, receivedMinor: 400 });
  });
});

describe('reimbursements repository', () => {
  it('creates, lists (oldest pending first), edits and deletes claims', async () => {
    const db = await makeMigratedDb();
    const newer = await createReimbursement(db, { title: ' Lunch ', amountMinor: 30000, claimedOn: '2026-11-20', note: '' });
    const older = await createReimbursement(db, { title: 'Cab', amountMinor: 45000, claimedOn: '2026-11-02', note: 'to client' });
    expect((await listReimbursements(db)).map((c) => c.id)).toEqual([older, newer]);
    expect((await listReimbursements(db))[1].title).toBe('Lunch');

    await updateReimbursement(db, newer, { title: 'Team lunch', amountMinor: 35000, claimedOn: '2026-11-20', note: '' });
    expect((await listReimbursements(db)).find((c) => c.id === newer)).toMatchObject({ title: 'Team lunch', amountMinor: 35000 });

    await deleteReimbursement(db, older);
    expect((await listReimbursements(db)).map((c) => c.id)).toEqual([newer]);
    await restoreReimbursement(db, older);
    expect(await listReimbursements(db)).toHaveLength(2);
  });

  it('rejects a claim with no name or no amount', async () => {
    const db = await makeMigratedDb();
    await expect(createReimbursement(db, { title: '  ', amountMinor: 100, claimedOn: '2026-11-01', note: '' })).rejects.toThrow(/name/);
    await expect(createReimbursement(db, { title: 'x', amountMinor: 0, claimedOn: '2026-11-01', note: '' })).rejects.toThrow(/Amount/);
  });

  it('marking received without an account only updates the claim', async () => {
    const db = await makeMigratedDb();
    const id = await createReimbursement(db, { title: 'Cab', amountMinor: 45000, claimedOn: '2026-11-02', note: '' });
    expect(await markReceived(db, id, { receivedOn: '2026-11-25', accountId: null })).toBeNull();
    expect((await listReimbursements(db))[0]).toMatchObject({ status: 'received', receivedOn: '2026-11-25', txId: null });
  });

  it('marking received with an account records income once, and reopening clears the link', async () => {
    const db = await makeMigratedDb();
    await db.runAsync(
      `INSERT INTO accounts (id, name, type, color, created_at, updated_at) VALUES ('acc1', 'Salary account', 'bank', '#0F766E', 'x', 'x')`,
    );
    const accountId = 'acc1';
    const id = await createReimbursement(db, { title: 'WFH chair', amountMinor: 250000, claimedOn: '2026-11-02', note: '' });

    const txId = await markReceived(db, id, { receivedOn: '2026-11-25', accountId });
    expect(txId).not.toBeNull();
    expect(await getTransaction(db, txId!)).toMatchObject({ kind: 'income', amountMinor: 250000, accountId, occurredOn: '2026-11-25' });
    // A second tap does not record the money twice.
    expect(await markReceived(db, id, { accountId })).toBe(txId);
    await reopenClaim(db, id);
    expect((await listReimbursements(db))[0]).toMatchObject({ status: 'pending', receivedOn: null, txId: null });
  });
});
