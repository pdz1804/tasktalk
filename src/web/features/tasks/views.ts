/** Which list a page shows. A label is addressed by id in the URL and by name in the API. */
export type ViewSpec =
  | { view: 'inbox' | 'today' | 'upcoming' }
  | { view: 'project'; projectId: string }
  | { view: 'label'; labelId: string }

export const viewPaths = {
  inbox: '/inbox',
  today: '/today',
  upcoming: '/upcoming',
  project: (id: string) => `/projects/${encodeURIComponent(id)}`,
  label: (id: string) => `/labels/${encodeURIComponent(id)}`,
}
