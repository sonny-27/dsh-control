// DSH rejects a whole tool call when its value is not lossless JSON:
// `undefined`, NaN/Infinity/-0, array holes, non-enumerable or symbol keys,
// class instances and cycles all fail with "value is not lossless JSON".
// Control results carry page and window facts, so one stray value must never
// discard an otherwise valid observation.

const MAX_DEPTH = 64

/** Whether a value already satisfies the lossless JSON rules DSH enforces. */
export function isLosslessJson(value) {
  return check(value, new Set(), 0)
}

/** Return a detached copy that is always lossless JSON. */
export function losslessJson(value) {
  return convert(value, new Set(), 0)
}

function check(value, ancestors, depth) {
  if (value === null) return true
  const type = typeof value
  if (type === 'string' || type === 'boolean') return true
  if (type === 'number') return Number.isFinite(value) && !Object.is(value, -0)
  if (type !== 'object') return false
  if (depth >= MAX_DEPTH || ancestors.has(value)) return false
  if (Array.isArray(value)) {
    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Array.prototype) return false
    if (Reflect.ownKeys(value).length !== value.length + 1) return false
    ancestors.add(value)
    for (let index = 0; index < value.length; index += 1) {
      if (!Object.hasOwn(value, index) || !check(value[index], ancestors, depth + 1)) { ancestors.delete(value); return false }
    }
    ancestors.delete(value)
    return true
  }
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== null && prototype !== Object.prototype) return false
  if (Reflect.ownKeys(value).some(key => typeof key !== 'string' || !Object.prototype.propertyIsEnumerable.call(value, key))) return false
  ancestors.add(value)
  for (const key of Object.keys(value)) {
    if (!check(value[key], ancestors, depth + 1)) { ancestors.delete(value); return false }
  }
  ancestors.delete(value)
  return true
}

function convert(value, ancestors, depth) {
  if (value === null) return null
  const type = typeof value
  if (type === 'string' || type === 'boolean') return value
  if (type === 'number') return Number.isFinite(value) && !Object.is(value, -0) ? value : null
  if (type === 'bigint') return String(value)
  // undefined, functions and symbols carry no JSON data.
  if (type !== 'object') return null
  if (depth >= MAX_DEPTH || ancestors.has(value)) return null
  if (Array.isArray(value)) {
    ancestors.add(value)
    const out = []
    for (let index = 0; index < value.length; index += 1) out.push(convert(value[index], ancestors, depth + 1))
    ancestors.delete(value)
    return out
  }
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== null && prototype !== Object.prototype) return describe(value)
  ancestors.add(value)
  const out = {}
  for (const key of Object.keys(value)) out[key] = convert(value[key], ancestors, depth + 1)
  ancestors.delete(value)
  return out
}

// Class instances such as SVGAnimatedString cannot be copied field by field
// without guessing; keep the value DSH already accepts elsewhere: a string.
function describe(value) {
  try {
    if (typeof value.baseVal === 'string') return value.baseVal
    const text = String(value)
    return typeof text === 'string' ? text : null
  } catch {
    return null
  }
}
