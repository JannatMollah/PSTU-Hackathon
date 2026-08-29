/**
 * Database seed — demo funding platform accounts.
 *
 * Idempotent: safe to run on an already-seeded database (the baseline
 * migration embeds the same rows, so this verifies/repairs them for dev
 * workflows).
 *
 * Rows (parity with the baseline migration under `prisma/migrations`):
 *   - LedgerAccount `DEMO_FUNDING_EQUITY_BDT` (type `DEMO_FUNDING_EQUITY`,
 *     currency `BDT`, status `ACTIVE`)
 *   - SystemAccount `Demo Funding Equity` (purpose `DEMO_FUNDING`, currency
 *     `BDT`, linked to the ledger account above)
 *
 * Run via: `pnpm --filter @repo/database db:seed`
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const LEDGER_CODE = 'DEMO_FUNDING_EQUITY_BDT';
const SYSTEM_NAME = 'Demo Funding Equity';
const SYSTEM_PURPOSE = 'DEMO_FUNDING';
const CURRENCY = 'BDT';

async function main(): Promise<void> {
    const ledgerAccount = await prisma.ledgerAccount.upsert({
        where: { code: LEDGER_CODE },
        update: {
            type: 'DEMO_FUNDING_EQUITY',
            currency: CURRENCY,
            status: 'ACTIVE',
        },
        create: {
            code: LEDGER_CODE,
            type: 'DEMO_FUNDING_EQUITY',
            currency: CURRENCY,
            status: 'ACTIVE',
        },
    });

    await prisma.systemAccount.upsert({
        where: { purpose_currency: { purpose: SYSTEM_PURPOSE, currency: CURRENCY } },
        update: {
            name: SYSTEM_NAME,
            ledgerAccountId: ledgerAccount.id,
            status: 'ACTIVE',
        },
        create: {
            name: SYSTEM_NAME,
            purpose: SYSTEM_PURPOSE,
            currency: CURRENCY,
            ledgerAccountId: ledgerAccount.id,
            status: 'ACTIVE',
        },
    });

    console.log(
        JSON.stringify({
            level: 'info',
            msg: 'seed complete',
            ledgerAccountCode: LEDGER_CODE,
            systemAccountPurpose: SYSTEM_PURPOSE,
            ledgerAccountId: ledgerAccount.id,
        }),
    );
}

main()
    .catch((error: unknown) => {
        console.error(
            JSON.stringify({
                level: 'error',
                msg: 'seed failed',
                error: error instanceof Error ? error.message : String(error),
            }),
        );
        process.exitCode = 1;
    })
    .finally(() => {
        void prisma.$disconnect();
    });
