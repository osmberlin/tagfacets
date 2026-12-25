import type { ObjectType } from '@/api/schemas'
import * as m from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'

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

/** The chosen object types as a heading. None and all mean the same. */
export const typesLabel = (types: ObjectType[]) =>
  types.length === 0 || types.length === 3
    ? m.type_all()
    : new Intl.ListFormat(getLocale()).format(types.map(typeLabel))
