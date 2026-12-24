import type { ObjectType } from '@/api/schemas'
import * as m from '@/paraglide/messages'

export const typeLabel = (type: ObjectType) => {
  switch (type) {
    case 'node':
      return m.type_nodes()
    case 'way':
      return m.type_ways()
    case 'relation':
      return m.type_relations()
  }
}
