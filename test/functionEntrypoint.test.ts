import { describe, expect, it } from 'vitest'
import { formValuesToFunctionRequest, functionToFormValues } from '@/components/cfunc/FunctionForm'
import { toFunctionRequest } from '@/utils/cfunc'
import type { FunctionResponse } from '@/types/cfunc'

const fn: FunctionResponse = {
  name: 'shop',
  namespace: 'ns1',
  pool: 'py',
  source: { url: 'https://git.example/team/functions.git', path: 'shop', entrypoint: 'main.handle', build: true },
  timeoutSeconds: 60,
  triggers: [],
  build: { status: 'succeeded' },
  status: { conditions: [] },
}

// PUT is a full replace, so a request without the entrypoint clears it.
describe('function entrypoint', () => {
  it('survives an edit in the form, under source', () => {
    const req = formValuesToFunctionRequest(functionToFormValues(fn))
    expect(req.source.entrypoint).toBe('main.handle')
    expect(req).not.toHaveProperty('entrypoint')
  })

  it('survives a redeploy, under source', () => {
    const req = toFunctionRequest(fn)
    expect(req.source.entrypoint).toBe('main.handle')
    expect(req).not.toHaveProperty('entrypoint')
  })
})
