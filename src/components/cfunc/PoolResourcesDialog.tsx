import React from 'react'
import type { UseFormRegister } from 'react-hook-form'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { PoolFormValues } from './PoolForm'

interface PoolResourcesDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  register: UseFormRegister<PoolFormValues>
  /** Empties the four fields, so the pool uses the size values again. */
  onClear: () => void
}

/** CPU and memory of a pool pod, set on top of the chosen size. The fields belong to the pool form. */
export const PoolResourcesDialog: React.FC<PoolResourcesDialogProps> = ({
  open, onOpenChange, register, onClear,
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="gap-5 sm:max-w-md">
      <DialogHeader className="gap-1.5 border-b border-border-subtle pb-4 pr-6">
        <DialogTitle>Custom resources</DialogTitle>
        <DialogDescription>
          Set the CPU and memory of each pool pod yourself. A field left empty keeps the value of the chosen size.
        </DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input label="CPU Request" className="font-mono" placeholder="e.g. 100m" {...register('cpuRequest')} />
        <Input label="CPU Limit" className="font-mono" placeholder="e.g. 500m" {...register('cpuLimit')} />
        <Input label="Memory Request" className="font-mono" placeholder="e.g. 128Mi" {...register('memoryRequest')} />
        <Input label="Memory Limit" className="font-mono" placeholder="e.g. 512Mi" {...register('memoryLimit')} />
      </div>
      <DialogFooter className="gap-2 border-t border-border-subtle pt-4 sm:space-x-0">
        <Button type="button" variant="outline" onClick={onClear}>Clear</Button>
        <Button type="button" onClick={() => onOpenChange(false)}>Done</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
)
