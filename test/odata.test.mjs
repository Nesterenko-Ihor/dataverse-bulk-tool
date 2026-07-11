import test from 'node:test'
import assert from 'node:assert/strict'

const storage = new Map()
globalThis.localStorage = {
	getItem: (key) => storage.get(key) ?? null,
	setItem: (key, value) => storage.set(key, String(value)),
	removeItem: (key) => storage.delete(key),
}

const { buildClause, buildFilter, fieldName } = await import('../src/services/odata.js')

const attr = (type, logicalName = 'sample_value') => ({
	type,
	logicalName,
	displayName: logicalName,
})

test('keeps Int64 precision in numeric filters', () => {
	assert.equal(buildClause({ op: 'eq', value: '9007199254740993' }, attr('BigInt')), 'sample_value eq 9007199254740993')
})

test('normalizes valid decimal literals', () => {
	assert.equal(buildClause({ op: 'gt', value: ',5' }, attr('Decimal')), 'sample_value gt 0.5')
	assert.equal(buildClause({ op: 'le', value: '12.' }, attr('Money')), 'sample_value le 12.0')
})

test('rejects invalid calendar dates', () => {
	assert.throws(() => buildClause({ op: 'ge', value: '2026-13-40' }, attr('DateTime')), /дата/)
})

test('escapes OData string literals', () => {
	assert.equal(buildClause({ op: 'contains', value: "O'Brien" }, attr('String', 'name')), "contains(name,'O''Brien')")
})

test('builds collection relation filters with any', () => {
	const row = { op: 'eq', value: 'active', rel: { nav: 'sample_children', kind: 'collection' } }
	assert.equal(buildClause(row, attr('String', 'sample_status')), "sample_children/any(o: o/sample_status eq 'active')")
})

test('uses lookup value properties and preserves group logic', () => {
	const lookup = { ...attr('Lookup', 'ownerid'), targets: ['systemuser'] }
	assert.equal(fieldName(lookup), '_ownerid_value')
	const query = {
		groupsLogic: 'or',
		groups: [
			{ logic: 'and', rows: [{ attrName: 'name', op: 'eq', value: 'A' }, { attrName: 'count', op: 'gt', value: '2' }] },
			{ logic: 'and', rows: [{ attrName: 'name', op: 'eq', value: 'B' }] },
		],
	}
	const attrs = { name: attr('String', 'name'), count: attr('Integer', 'count') }
	assert.equal(buildFilter(query, attrs), "(name eq 'A' and count gt 2) or name eq 'B'")
})
