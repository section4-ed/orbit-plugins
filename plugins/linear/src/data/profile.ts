import readProfile from '../../profiles/provider-reads.json'
import { isIssueKey, isIssueNumber, isRecord, isUuid } from './parse'
import type { ReadRequest } from './types'

type Rule = { const?: boolean | number | string | readonly string[]; format?: string }
type ArgumentRules = Record<string, Rule | undefined>
type Operation = {
  name: string
  rows?: string
  variants: readonly { args: ArgumentRules }[]
}

const operations: readonly Operation[] = readProfile.operations

function plainData(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) return null
  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return null
  const entries: [string, unknown][] = []
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') return null
    const property = Object.getOwnPropertyDescriptor(value, key)
    if (!property?.enumerable || !Object.hasOwn(property, 'value')) return null
    entries.push([key, property.value])
  }
  return Object.fromEntries(entries)
}

function matchesRule(value: unknown, rule: Rule): boolean {
  if (Object.hasOwn(rule, 'const')) {
    const expected = rule.const
    if (!Array.isArray(expected)) return value === expected
    return Array.isArray(value) && value.length === expected.length && expected.every((field, i) => value[i] === field)
  }
  switch (rule.format) {
    case 'uuid': return isUuid(value)
    case 'number': return isIssueNumber(value)
    case 'reference': return isUuid(value) || isIssueKey(value)
    case 'observed': return typeof value === 'string' && value.trim().length > 0
    default: return false
  }
}

function matchesArgs(args: Record<string, unknown>, rules: ArgumentRules, cursor: string | undefined): boolean {
  const allowedKeys = Object.entries(args).every(([key, value]) => (
    key === cursor ? matchesRule(value, { format: 'observed' }) : Object.hasOwn(rules, key)
  ))
  return allowedKeys && Object.entries(rules).every(([key, rule]) => (
    rule && Object.hasOwn(args, key) && matchesRule(args[key], rule)
  ))
}

export function validateRequest(input: unknown): ReadRequest {
  const request = plainData(input)
  if (request && Object.keys(request).length === 2) {
    const { operation } = request
    const args = plainData(request.args)
    const declared = operations.find(candidate => candidate.name === operation)
    const variant = declared && args && declared.variants.find(({ args: rules }) => matchesArgs(args, rules, declared.rows ? 'cursor' : undefined))
    if (args && variant) {
      // Use the declared field projection after checking the caller's selection.
      const fields = variant.args.fields?.const
      if (Array.isArray(fields)) args.fields = [...fields]
      return { operation, args } as ReadRequest
    }
  }
  throw new Error('This request is outside the Linear read profile.')
}
