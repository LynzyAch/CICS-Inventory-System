import { ObjectId } from 'mongodb'
import { createAuthenticationStore } from './authentication-store.js'
import { movement, setup } from './inventory-model.js'

const records = [
  ['DEMO-EQP-001', 'Digital projector', 'Classroom equipment', 5, 2, 'unit'],
  ['DEMO-EQP-002', 'Laptop loaner', 'Classroom equipment', 8, 2, 'unit'],
  ['DEMO-EQP-003', 'USB document camera', 'Classroom equipment', 2, 2, 'unit'],
  ['DEMO-EQP-004', 'Portable PA speaker', 'Classroom equipment', 3, 1, 'unit'],
  ['DEMO-EQP-005', 'Classroom tripod', 'Classroom equipment', 0, 1, 'unit'],
  ['DEMO-EQP-006', 'Robotic arm kit', 'Robotics equipment', 4, 1, 'kit'],
  ['DEMO-EQP-007', 'Multimeter kit', 'Robotics equipment', 6, 2, 'kit'],
  ['DEMO-SUP-008', 'AA battery pack', 'Consumable supplies', 18, 5, 'pack'],
  ['DEMO-SUP-009', 'Whiteboard marker set', 'Consumable supplies', 3, 4, 'set'],
  ['DEMO-SUP-010', 'USB-C cable', 'Consumable supplies', 14, 4, 'unit'],
]

const store = createAuthenticationStore(process.env.MONGODB_URI?.trim())
try {
  const db = await store.database()
  await setup(db)
  const items = db.collection('InventoryItems')
  const directory = db.collection('InventoryDirectory')
  const inserted = await db.client.withSession(session => session.withTransaction(async () => {
    const references = new Map()
    async function reference(kind, name) {
      if (!references.has(name)) {
        const entry = await directory.findOneAndUpdate(
          { kind, key: name.toLowerCase() }, { $setOnInsert: { name } },
          { session, upsert: true, returnDocument: 'after' },
        )
        references.set(name, entry._id)
      }
      return references.get(name)
    }

    let count = 0
    for (const [code, name, categoryName, available, reorder, unit] of records) {
      if (await items.findOne({ code }, { session, projection: { _id: 1 } })) continue
      const kind = code.startsWith('DEMO-EQP') ? 'equipment' : 'supply'
      const category = await reference('category', 'Sample ' + categoryName.toLowerCase())
      const location = await reference('location', kind === 'equipment' ? 'Sample equipment room' : 'Sample supply cabinet')
      const item = {
        _id: new ObjectId(), code, name, category, location, unit, kind, available, reorder,
        borrowed: 0, damaged: 0, missing: 0, suppliers: [], archived: false,
        description: 'Sample inventory item', createdAt: new Date(),
      }
      await items.insertOne(item, { session })
      await movement(db, session, { id: 'sample-inventory', email: 'Sample inventory' }, item,
        'STOCK_IN', available, 'Opening sample inventory', { availableChange: available })
      count++
    }
    return count
  }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } }))
  console.log('Added ' + inserted + ' sample items. Existing product IDs were preserved.')
} catch (error) {
  console.error('Sample inventory could not be added (' + error.name + ').')
  process.exitCode = 1
} finally {
  await store.close()
}
