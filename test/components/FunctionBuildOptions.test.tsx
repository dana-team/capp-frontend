// @vitest-environment jsdom
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import { FunctionForm, formValuesToFunctionRequest, functionToFormValues } from '@/components/cfunc/FunctionForm'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { FunctionResponse } from '@/types/cfunc'

vi.mock('@/hooks/useCfunc', () => ({ usePools: () => ({ data: [{ name: 'py', flavor: 'python' }] }) }))
vi.mock('@/hooks/useSecrets', () => ({ useSecrets: () => ({ data: [] }) }))
vi.mock('@/hooks/useConfigmaps', () => ({ useConfigmaps: () => ({ data: [] }) }))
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

test('each build option explains itself and the chosen one is sent', async () => {
  const onSubmit = vi.fn()
  render(
    <MemoryRouter><TooltipProvider>
      <FunctionForm
        initialValues={functionToFormValues(fn)}
        onSubmit={onSubmit}
        onCancel={() => {}}
        submitLabel="Save"
        namespace="team"
        isEdit
      />
    </TooltipProvider></MemoryRouter>,
  )

  expect(screen.getByRole('radio', { name: /^Automatic.*by default if the Pool supports it/ })).toBeTruthy()
  expect((screen.getByRole('radio', { name: /^Build.*dependencies/ }) as HTMLInputElement).checked).toBe(true)

  fireEvent.click(screen.getByRole('radio', { name: /^No build.*as it is in Git/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  await waitFor(() => expect(onSubmit).toHaveBeenCalled())
  expect(formValuesToFunctionRequest(onSubmit.mock.calls[0][0]).source.build).toBe(false)
})
