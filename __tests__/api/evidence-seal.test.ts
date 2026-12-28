/** @jest-environment node */

import fs from 'fs'
import os from 'os'
import path from 'path'
import { NextRequest } from 'next/server'
import { getServerSession } from 'next-auth/next'

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }))
jest.mock('@/app/api/auth/[...nextauth]/route', () => ({ authOptions: {} }))
jest.mock('@/lib/gemini', () => ({
    analyzeDocument: jest.fn(async () => ({
        controls: [{ id: 'CC1', name: 'Fixture control', status: 'compliant', evidence: 'Fixture' }],
        riskLevel: 'low', summary: 'Synthetic analysis',
    })),
}))

// The real route on a real directory: these tests edit the files behind its back.
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'certiflow-seal-'))
const DB_PATH = path.join(directory, 'evidence.json')
const SEAL_PATH = path.join(directory, 'evidence-seals.jsonl')
const session = jest.mocked(getServerSession)
let route: typeof import('@/app/api/evidence/route')

type Row = [string, Record<string, unknown>]
const url = (query = '') => new NextRequest(`http://localhost/api/evidence${query}`)
const readRows = (): Row[] => JSON.parse(fs.readFileSync(DB_PATH, 'utf-8'))
const writeRows = (rows: Row[]) => fs.writeFileSync(DB_PATH, JSON.stringify(rows, null, 2))
const as = (role: string) => session.mockResolvedValue({ user: { email: 'fixture@example.test', role }, expires: '' })

async function upload(name: string, mime = 'application/pdf') {
    const form = new FormData()
    form.set('file', new File(['Synthetic evidence'], mime === 'text/plain' ? 'a.txt' : 'a.pdf', { type: mime }))
    form.set('name', name)
    const response = await route.POST(new NextRequest('http://localhost/api/evidence', { method: 'POST', body: form }))
    await new Promise(resolve => setTimeout(resolve, 2)) // distinct uploadedAt, so index order is upload order
    return response
}
async function manifest() {
    const response = await route.GET(url('?format=manifest'))
    return { status: response.status, body: await response.json() }
}
const firstSeal = (expectedRoot: unknown, operation = 'seal-existing-store') => route.PATCH(new NextRequest('http://localhost/api/evidence', {
    method: 'PATCH', body: JSON.stringify({ operation, expectedRoot }),
}))
async function expectTampered(reason: string, brokenAt?: number) {
    const seals = fs.existsSync(SEAL_PATH) ? fs.readFileSync(SEAL_PATH, 'utf-8') : null
    const { status, body } = await manifest()
    expect(status).toBe(409)
    expect(body.manifest).toBeUndefined()
    expect(body.verification).toMatchObject({ valid: false, status: 'tampered', reason })
    expect(body.verification.brokenAt).toBe(brokenAt)
    expect((await route.GET(url('?format=oscal'))).status).toBe(409)
    expect((await (await route.GET(url())).json()).integrity).toMatchObject({ valid: false, status: 'tampered' })
    // Asking again must not heal it, and no read may touch the seals.
    expect((await manifest()).status).toBe(409)
    expect(fs.existsSync(SEAL_PATH) ? fs.readFileSync(SEAL_PATH, 'utf-8') : null).toBe(seals)
}

beforeAll(async () => {
    const cwd = jest.spyOn(process, 'cwd').mockReturnValue(directory)
    route = await import('@/app/api/evidence/route')
    cwd.mockRestore()
})
beforeEach(async () => {
    fs.rmSync(DB_PATH, { force: true })
    fs.rmSync(SEAL_PATH, { force: true })
    jest.spyOn(console, 'error').mockImplementation(() => {})
    as('admin')
    for (const name of ['zero', 'one', 'two']) expect((await upload(name)).status).toBe(200)
})
afterEach(() => { jest.restoreAllMocks() })
afterAll(() => { fs.rmSync(directory, { recursive: true, force: true }) })

describe('evidence seal through the evidence route', () => {
    it('verifies after uploads, analysis updates and a delete', async () => {
        expect((await upload('text', 'text/plain')).status).toBe(200)
        expect((await route.DELETE(url(`?id=${readRows()[0][0]}`))).status).toBe(200)

        const { status, body } = await manifest()
        expect(status).toBe(200)
        expect(body.verification).toMatchObject({ valid: true, status: 'verified', size: 3, sealedSize: 3 })
        expect(body.verification.sealedRoot).toBe(body.manifest.root)
        expect((await (await route.GET(url())).json()).integrity.status).toBe('verified')
        // 3 binary uploads, 3 saves for the analyzed text file, 1 delete.
        const seals = fs.readFileSync(SEAL_PATH, 'utf-8').trim().split('\n').map(line => JSON.parse(line))
        expect(seals.map(seal => seal.size)).toEqual([1, 2, 3, 4, 4, 4, 3])
        seals.slice(1).forEach((seal, index) => expect(seal.previousSealHash).toBe(seals[index].sealHash))
    })

    it('reports an edited record and names it', async () => {
        const rows = readRows()
        rows[1][1].name = 'edited'
        writeRows(rows)
        await expectTampered('records do not match the seal', 1)
    })

    it('reports a deleted record', async () => {
        const rows = readRows()
        rows.splice(1, 1)
        writeRows(rows)
        await expectTampered('records do not match the seal', 1)
    })

    it('reports a deleted last record and a deleted store file', async () => {
        writeRows(readRows().slice(0, 2))
        await expectTampered('records do not match the seal', 2)
        fs.rmSync(DB_PATH)
        await expectTampered('records do not match the seal', 0)
    })

    it('reports a record appended behind the app', async () => {
        const rows = readRows()
        writeRows([...rows, ['ev-planted', { ...rows[2][1], id: 'ev-planted', uploadedAt: '2999-01-01T00:00:00.000Z' }]])
        await expectTampered('records do not match the seal', 3)
    })

    it('reports a missing or emptied seal file', async () => {
        fs.rmSync(SEAL_PATH)
        await expectTampered('seal missing')
        fs.writeFileSync(SEAL_PATH, '')
        await expectTampered('seal missing')
    })

    it('reports a seal computed from tampered data without the chain link', async () => {
        const original = fs.readFileSync(SEAL_PATH, 'utf-8')
        const rows = readRows()
        rows[1][1].name = 'edited'

        // The forger runs the app itself on the edited rows to get a well-formed seal.
        fs.rmSync(SEAL_PATH)
        writeRows(rows)
        const { body } = await manifest()
        expect((await firstSeal(body.verification.root)).status).toBe(200)
        const forged = fs.readFileSync(SEAL_PATH, 'utf-8')

        fs.writeFileSync(SEAL_PATH, original + forged)
        await expectTampered('seal chain broken')
        const lines = original.split('\n')
        lines[2] = forged.trim()
        fs.writeFileSync(SEAL_PATH, lines.join('\n'))
        await expectTampered('seal chain broken')
    })

    it.each([
        ['a changed root', (text: string) => text.replace(/"root":"./, '"root":"x')],
        ['a removed first seal', (text: string) => text.slice(text.indexOf('\n') + 1)],
        ['a half-written last line', (text: string) => text.slice(0, -20)],
        ['bytes that are not JSON', (text: string) => `${text}null\n`],
    ])('reports %s in the seal file', async (_name, change) => {
        fs.writeFileSync(SEAL_PATH, change(fs.readFileSync(SEAL_PATH, 'utf-8')))
        await expectTampered('seal chain broken')
    })

    it('reports old records put back under newer seals', async () => {
        const old = fs.readFileSync(DB_PATH, 'utf-8')
        await upload('three')
        fs.writeFileSync(DB_PATH, old)
        await expectTampered('records do not match the seal', 3)
    })

    it('refuses to write over tampered records, so no write can launder them', async () => {
        const rows = readRows()
        rows[0][1].name = 'edited'
        writeRows(rows)
        const [records, seals] = [fs.readFileSync(DB_PATH, 'utf-8'), fs.readFileSync(SEAL_PATH, 'utf-8')]
        expect((await upload('after')).status).toBe(409)
        expect((await route.DELETE(url(`?id=${rows[1][0]}`))).status).toBe(409)
        expect(fs.readFileSync(DB_PATH, 'utf-8')).toBe(records)
        expect(fs.readFileSync(SEAL_PATH, 'utf-8')).toBe(seals)
    })

    it('never seals an unsealed store on its own, and does so once when asked', async () => {
        fs.rmSync(SEAL_PATH)
        expect((await upload('later')).status).toBe(200)
        expect(fs.existsSync(SEAL_PATH)).toBe(false)
        await expectTampered('seal missing')

        const { root } = (await manifest()).body.verification
        as('user')
        expect((await firstSeal(root)).status).toBe(403)
        session.mockResolvedValue(null)
        expect((await firstSeal(root)).status).toBe(401)
        as('admin')
        expect((await firstSeal(root, 'seal')).status).toBe(400)
        expect((await firstSeal(undefined)).status).toBe(400)
        expect((await firstSeal('0'.repeat(64))).status).toBe(409)
        expect(fs.existsSync(SEAL_PATH)).toBe(false)

        expect((await firstSeal(root)).status).toBe(200)
        expect(JSON.parse(fs.readFileSync(SEAL_PATH, 'utf-8'))).toMatchObject({ kind: 'first-seal', size: 4, root })
        expect((await manifest()).body.verification.status).toBe('verified')
        expect((await upload('sealed')).status).toBe(200)
        expect((await manifest()).body.verification).toMatchObject({ status: 'verified', size: 5 })
        expect((await firstSeal(root)).status).toBe(409)
    })

    it('will not use the first-seal operation to accept tampered records', async () => {
        const rows = readRows()
        rows[0][1].name = 'edited'
        writeRows(rows)
        expect((await firstSeal((await manifest()).body.verification.root)).status).toBe(409)
        await expectTampered('records do not match the seal', 0)
    })

    it('undoes the write when its seal cannot be stored', async () => {
        const [records, seals] = [fs.readFileSync(DB_PATH, 'utf-8'), fs.readFileSync(SEAL_PATH, 'utf-8')]
        const append = fs.appendFileSync
        jest.spyOn(fs, 'appendFileSync').mockImplementationOnce((file, data) => {
            append(file, String(data).slice(0, 30))
            throw Object.assign(new Error('Synthetic ENOSPC'), { code: 'ENOSPC' })
        })
        expect((await upload('unsealable')).status).toBe(500)
        expect(fs.readFileSync(DB_PATH, 'utf-8')).toBe(records)
        expect(fs.readFileSync(SEAL_PATH, 'utf-8')).toBe(seals)
        expect((await manifest()).body.verification.status).toBe('verified')
    })

    // Documents the limit, so nobody mistakes the seal for more than it is.
    it('cannot see a history whose records and seals were both rewritten', async () => {
        const trueRoot = (await manifest()).body.verification.sealedRoot
        const rows = readRows()
        rows[1][1].name = 'edited'
        writeRows(rows)
        fs.rmSync(SEAL_PATH)
        expect((await firstSeal((await manifest()).body.verification.root)).status).toBe(200)
        const { verification } = (await manifest()).body
        expect(verification.status).toBe('verified')
        expect(verification.sealedRoot).not.toBe(trueRoot) // only a copy of the root kept elsewhere tells
    })
})
