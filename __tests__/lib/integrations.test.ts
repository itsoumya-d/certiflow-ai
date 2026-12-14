import {
  AVAILABLE_INTEGRATIONS,
  AWSIntegration,
  BaseIntegration,
  EvidenceResult,
  getIntegration,
} from '@/lib/integrations'

describe('lib/integrations boundary, error, timeout, and concurrency behavior', () => {
  beforeEach(() => {
    jest.useFakeTimers()
    jest.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    jest.useRealTimers()
    jest.restoreAllMocks()
  })

  describe('registry and empty/invalid inputs', () => {
    test('returns null for empty, unknown, and inherited prototype keys', () => {
      expect(getIntegration('')).toBeNull()
      expect(getIntegration('   ')).toBeNull()
      expect(getIntegration('nonexistent-provider')).toBeNull()
      expect(getIntegration('toString')).toBeNull()
      expect(Object.prototype.hasOwnProperty.call(AVAILABLE_INTEGRATIONS, 'aws')).toBe(true)
    })

    test('returns fresh isolated integration instances per lookup', () => {
      const first = getIntegration('aws')
      const second = getIntegration('aws')

      expect(first).toBeInstanceOf(AWSIntegration)
      expect(first).toBeInstanceOf(BaseIntegration)
      expect(second).toBeInstanceOf(AWSIntegration)
      expect(first).not.toBe(second)
    })

    test('validateConfig returns false before connect and when region is empty', async () => {
      const aws = new AWSIntegration()
      await expect(aws.validateConfig()).resolves.toBe(false)

      const connectPromise = aws.connect({
        accessKeyId: 'AKIATESTEXAMPLE',
        secretAccessKey: 'secret-placeholder',
        region: '',
      })
      await jest.advanceTimersByTimeAsync(800)
      await expect(connectPromise).resolves.toBe(true)
      await expect(aws.validateConfig()).resolves.toBe(false)
    })
  })

  describe('error handling and disconnected state', () => {
    test('collectEvidence rejects when integration has never connected', async () => {
      const aws = new AWSIntegration()
      await expect(aws.collectEvidence('CC6.1')).rejects.toThrow('Integration not connected')
      await expect(aws.collectEvidence('')).rejects.toThrow('Integration not connected')
    })

    test('disconnect clears connection and config so subsequent collectEvidence rejects', async () => {
      const aws = new AWSIntegration()
      const connectPromise = aws.connect({
        accessKeyId: 'AKIATESTEXAMPLE',
        secretAccessKey: 'secret-placeholder',
        region: 'ap-southeast-2',
      })
      await jest.advanceTimersByTimeAsync(800)
      await connectPromise

      await expect(aws.validateConfig()).resolves.toBe(true)
      await expect(aws.disconnect()).resolves.toBe(true)

      expect(aws.connected).toBe(false)
      expect(aws.config).toBeUndefined()
      await expect(aws.validateConfig()).resolves.toBe(false)
      await expect(aws.collectEvidence('CC6.1')).rejects.toThrow('Integration not connected')
    })
  })

  describe('timeouts and pending connection lifecycle', () => {
    test('connect remains incomplete before 800ms timer elapses and rejects tight deadline', async () => {
      const aws = new AWSIntegration()
      const connectPromise = aws.connect({
        accessKeyId: 'AKIATESTEXAMPLE',
        secretAccessKey: 'secret-placeholder',
        region: 'us-east-1',
      })

      const deadlinePromise = new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('Connection timed out after 500ms')), 500)
      })

      const raced = Promise.race([connectPromise, deadlinePromise])
      await jest.advanceTimersByTimeAsync(500)
      await expect(raced).rejects.toThrow('Connection timed out after 500ms')
      expect(aws.connected).toBe(false)

      await jest.advanceTimersByTimeAsync(300)
      await expect(connectPromise).resolves.toBe(true)
      expect(aws.connected).toBe(true)
      expect(aws.lastSync).toBeInstanceOf(Date)
      expect(aws.config).toEqual({ region: 'us-east-1', accountId: '123456789012' })
    })
  })

  describe('concurrency and control routing', () => {
    test('handles concurrent collectEvidence calls cleanly across distinct controls', async () => {
      const aws = new AWSIntegration()
      const connectPromise = aws.connect({
        accessKeyId: 'AKIATESTEXAMPLE',
        secretAccessKey: 'secret-placeholder',
        region: 'ap-southeast-2',
      })
      await jest.advanceTimersByTimeAsync(800)
      await connectPromise

      const controls = ['CC6.1', 'encryption', 'CC6.2', '', 'IAM.1']
      const results: EvidenceResult[] = await Promise.all(
        controls.map(id => aws.collectEvidence(id))
      )

      expect(results).toHaveLength(controls.length)
      expect(results[0].controlId).toBe('CC6.1')
      expect(results[0].rawEvidence).toMatchObject({
        service: 's3',
        check: 'ServerSideEncryptionConfiguration',
        value: 'AES256',
      })
      expect(results[1].controlId).toBe('encryption')
      expect(results[1].rawEvidence).toMatchObject({ service: 's3' })
      expect(results[2].rawEvidence).toMatchObject({ service: 'iam', check: 'MFAEnabled', value: true })
      expect(results[3].controlId).toBe('')
      expect(results[4].rawEvidence).toMatchObject({ service: 'iam' })
      for (const r of results) {
        expect(r.status).toBe('compliant')
        expect(r.timestamp).toBeInstanceOf(Date)
      }
    })

    test('concurrent instances stay isolated during interleaved connect and disconnect', async () => {
      const a = getIntegration('aws')
      const b = getIntegration('aws')
      expect(a).not.toBeNull()
      expect(b).not.toBeNull()

      const connectA = a!.connect({
        accessKeyId: 'AKIA-A',
        secretAccessKey: 'sec-a',
        region: 'us-west-2',
      })
      const connectB = b!.connect({
        accessKeyId: 'AKIA-B',
        secretAccessKey: 'sec-b',
        region: 'eu-west-1',
      })

      await jest.advanceTimersByTimeAsync(800)
      await Promise.all([connectA, connectB])

      await a!.disconnect()
      expect(a!.connected).toBe(false)
      expect(b!.connected).toBe(true)
      await expect(b!.validateConfig()).resolves.toBe(true)
      await expect(a!.collectEvidence('CC6.1')).rejects.toThrow('Integration not connected')
      await expect(b!.collectEvidence('CC6.1')).resolves.toMatchObject({
        controlId: 'CC6.1',
        status: 'compliant',
      })
    })
  })
})
