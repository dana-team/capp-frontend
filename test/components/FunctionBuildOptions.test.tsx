// @vitest-environment jsdom
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { FunctionForm, formValuesToFunctionRequest, functionToFormValues } from '@/components/cfunc/FunctionForm'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { FunctionResponse } from '@/types/cfunc'

const pools = vi.hoisted(() => ({
  data: undefined as undefined | { name: string; flavor: string; builder?: { image: string } }[],
}))
vi.mock('@/hooks/useCfunc', () => ({ usePools: () => pools }))
vi.mock('@/hooks/useSecrets', () => ({ useSecrets: () => ({ data: [] }) }))
vi.mock('@/hooks/useConfigmaps', () => ({ useConfigmaps: () => ({ data: [] }) }))
beforeEach(() => {
  pools.data = [
    { name: 'py', flavor: 'python', builder: { image: 'python-builder' } },
    { name: 'plain', flavor: 'python' },
  ]
})
afterEach(cleanup)

const fn: FunctionResponse = {
  name: 'hello',
  namespace: 'team',
  pool: 'py',
  source: { url: 'https://git.example/team/functions.git', path: 'hello', build: true },
  timeoutSeconds: 60,
  triggers: [],
  build: { status: 'succeeded' },
  status: { conditions: [] },
}

const EMPTY_FN: FunctionResponse = { ...fn, pool: '', source: { url: fn.source.url } }

function renderForm(initial: FunctionResponse, isEdit: boolean) {
  const onSubmit = vi.fn()
  render(
    <MemoryRouter><TooltipProvider>
      <FunctionForm
        initialValues={functionToFormValues(initial)}
        onSubmit={onSubmit}
        onCancel={() => {}}
        submitLabel="Save"
        namespace="team"
        isEdit={isEdit}
      />
    </TooltipProvider></MemoryRouter>,
  )
  return async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    return formValuesToFunctionRequest(onSubmit.mock.calls[0][0]).source.build
  }
}

const option = (name: RegExp) => screen.getByRole('radio', { name }) as HTMLInputElement
const buildOption = () => option(/^Build/)
const noBuildOption = () => option(/^No build/)
const selectPool = (name: string) => fireEvent.change(screen.getByLabelText(/^Pool/), { target: { value: name } })

test('each build option explains itself and the chosen one is sent', async () => {
  const save = renderForm(fn, true)
  expect(screen.getAllByRole('radio')).toHaveLength(2)
  expect(option(/^Build.*Installs dependencies/).checked).toBe(true)
  fireEvent.click(option(/^No build.*as it is in Git/))
  expect(await save()).toBe(false)
})

test('a new function starts from what its Pool can do', async () => {
  const save = renderForm(EMPTY_FN, false)
  expect([buildOption().disabled, noBuildOption().disabled]).toEqual([true, true])

  selectPool('plain')
  expect(noBuildOption().checked).toBe(true)
  expect(option(/^Build.*Not available/).disabled).toBe(true)

  selectPool('py')
  expect(buildOption().checked).toBe(true)
  fireEvent.click(noBuildOption())
  selectPool('plain')
  selectPool('py')
  expect(await save()).toBe(true)
})

test('a saved choice stays, unless the new Pool cannot build', async () => {
  renderForm({ ...fn, source: { ...fn.source, build: false } }, true)
  expect(noBuildOption().checked).toBe(true)
  cleanup()

  const save = renderForm(fn, true)
  selectPool('plain')
  expect(await save()).toBe(false)
})

test('without the Pools the saved choice is sent, and no choice is left to the backend', async () => {
  pools.data = undefined
  expect(await renderForm(fn, true)()).toBe(true)
  cleanup()
  expect(await renderForm({ ...fn, source: { url: fn.source.url } }, true)()).toBeUndefined()
})
