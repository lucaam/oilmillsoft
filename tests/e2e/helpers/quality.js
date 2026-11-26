// Data helpers of the WG-Q spec (docs/specs/parere-ondata-g.md §1, E2E quality.spec.js): a laboratory
// and a panel, a sample of the oil of an owner in a tank with its analysis (the values of
// acceptance criterion Q-01: an extra vergine at every limit), the processing line L1 and the
// quality policy changed and given back. Paths relative to /api/v1.
//
//   const q = qualityApi(page)                                   // the page's session (admin by default)
//   const { sample, analysis } = await q.analysisOf({ tank, customer })
//   await q.withLine({ extraction_system: 'centrifuge_2ph' }, async () => { ... })
//   await q.withPolicy({ cold_declaration_submitted_on: '2026-11-01' }, async () => { ... })
const { expect } = require('@playwright/test')
const { api } = require('./fase2')

// Q-01: an extra vergine at every limit of table A (inclusive)
const EVO_AT_LIMIT = {
  free_acidity: '0.80', peroxide_value: '20.0', k232: '2.50', k_ext: '0.22', k_ext_wavelength: '270', delta_k: '0.010',
  median_defect: '0.0', median_fruity: '1.5', ethyl_esters: '35',
}
// today in the mill's time zone, as YYYY-MM-DD
const millDay = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date())
const unique = () => `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 100)}`

async function ok(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.status() === 204 ? null : response.json()
}

function qualityApi(pageOrRequest) {
  const client = api(pageOrRequest)
  const self = {
    client,

    async laboratory(fields = {}) {
      return ok(await client.post('/quality/laboratories/', { name: `Laboratorio E2E ${unique()}`, accreditation_body: 'ACCREDIA',
        accreditation_number: `${unique()}L`, ...fields }), 'laboratory')
    },

    async panel(fields = {}) {
      return ok(await client.post('/quality/panels/', { name: `Panel E2E ${unique()}`, recognition_ref: 'Elenco MASAF', ...fields }), 'panel')
    },

    // a classification sample of `customer`'s oil in `tank`, sent now to a new laboratory, and its
    // analysis with `values` and a recognised panel
    async analysisOf({ tank, customer, values = EVO_AT_LIMIT }) {
      const laboratory = await self.laboratory()
      const panel = await self.panel()
      const sample = await ok(await client.post('/quality/samples/', {
        tank_id: tank.id, customer_id: customer ? customer.id : null, purpose: 'classification', laboratory_id: laboratory.id,
        sent_to_lab_on: millDay(),
      }), 'sample')
      const created = await ok(await client.post('/quality/analyses/', {
        sample_id: sample.id, report_number: `E2E/${unique()}`, report_date: millDay(), panel_id: panel.id, ...values,
      }), 'analysis')
      return { laboratory, panel, sample, analysis: created.analysis }
    },

    async line(code = 'L1') {
      const lines = await client.getJson('/processing-lines/')
      const line = lines.find((item) => item.code === code)
      expect(line, `line ${code}`).toBeTruthy()
      return line
    },

    // `changes` of the line for the time of `fn`, then its previous values back
    async withLine(changes, fn, code = 'L1') {
      const before = await self.line(code)
      const restore = Object.fromEntries(Object.keys(changes).map((key) => [key, before[key]]))
      const changed = Object.keys(changes).some((key) => before[key] !== changes[key])
      if (changed) await ok(await client.patch(`/processing-lines/${before.id}/`, changes), `PATCH line ${code}`)
      try {
        return await fn(before)
      } finally {
        const now = await self.line(code)
        if (Object.keys(restore).some((key) => now[key] !== restore[key])) {
          await ok(await client.patch(`/processing-lines/${before.id}/`, restore), `restore line ${code}`)
        }
      }
    },

    async policy() {
      return client.getJson('/admin-policy/quality/')
    },

    // `changes` of the quality policy for the time of `fn`, then the previous values back
    async withPolicy(changes, fn) {
      const before = await self.policy()
      const restore = Object.fromEntries(Object.keys(changes).map((key) => [key, before[key]]))
      await ok(await client.patch('/admin-policy/quality/', changes), 'PATCH the quality policy')
      try {
        return await fn(before)
      } finally {
        // one PATCH: the section is validated as a whole (a withdrawal needs its declaration)
        await ok(await client.patch('/admin-policy/quality/', restore), 'restore the quality policy')
      }
    },

    async milling(batchId) {
      return client.getJson(`/quality/millings/${batchId}/`)
    },
  }
  return self
}

module.exports = { EVO_AT_LIMIT, millDay, qualityApi }
