/* Location: app/cup/server/cup-sheets.ts */

import {
    addCupSubmissionRow,
    readCupBracketRows,
    readCupConfigRows,
    readCupSubmissionRows,
    writeCupBracketRows,
    writeCupConfigRows,
} from '../../_shared/lib/sheets/cup';
import { parseCupConfig, serializeCupConfig } from '../lib/cup-config';
import type { CupConfig, CupMatchup, CupStageId, CupSubmissionStatus, ProcessedCupSheetData } from '../types/cup-types';

function parseSubmissionStatus(raw: string | undefined): CupSubmissionStatus {
    const normalized = String(raw ?? '')
        .trim()
        .toUpperCase();
    if (normalized === 'N' || normalized === 'REJECTED') return 'REJECTED';
    if (normalized === 'Y' || normalized === 'CONFIRMED') return 'CONFIRMED';
    return 'PENDING';
}

function serializeSubmissionStatus(status: CupSubmissionStatus): string {
    if (status === 'REJECTED') return 'N';
    if (status === 'CONFIRMED') return 'Y';
    return '';
}

/**
 * The cup domain's view of its own sheets.
 *
 * `_shared/lib/sheets/cup.ts` handles the sheet I/O and caching and returns raw rows;
 * every cup-shaped decision — parsing the config, narrowing a stage string to a
 * `CupStageId`, typing the status cell into `CupSubmissionStatus`, turning bracket
 * rows into `CupMatchup`s — happens here.
 *
 * It used to happen in the reader, which is why `_shared` imported `cup/lib/cup-config`
 * and `cup/types`. See P2.3 in `.kiro/backlog.md`.
 */

export async function readCupSubmissions(): Promise<ProcessedCupSheetData[]> {
    const rows = await readCupSubmissionRows();

    return rows.map((row) => ({
        ...row,
        status: parseSubmissionStatus(row.status),
        stage: row.stage as CupStageId,
        adminReason: row.adminReason ?? '',
    }));
}

export async function addCupSubmission(submission: ProcessedCupSheetData): Promise<void> {
    await addCupSubmissionRow({
        ...submission,
        status: serializeSubmissionStatus(submission.status),
    });
}

export async function readCupConfig(): Promise<CupConfig> {
    return parseCupConfig(await readCupConfigRows());
}

export async function writeCupConfig(config: CupConfig): Promise<void> {
    await writeCupConfigRows(serializeCupConfig(config));
}

export async function readCupBracket(): Promise<CupMatchup[]> {
    const rows = await readCupBracketRows();

    return rows.map((row) => ({
        ...row,
        stage: row.stage as CupStageId,
        parentStage: row.parentStage === undefined ? undefined : (row.parentStage as CupStageId),
    }));
}

export async function writeCupBracket(matchups: CupMatchup[]): Promise<void> {
    await writeCupBracketRows(matchups);
}
