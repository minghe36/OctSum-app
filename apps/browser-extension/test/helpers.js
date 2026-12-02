const { structuredClone } = globalThis
export function memoryStorage(initial = {}) {
  const data = structuredClone(initial)
  return {
    data,
    get: async key => ({ [key]: structuredClone(data[key]) }),
    set: async values => Object.assign(data, structuredClone(values)),
  }
}
