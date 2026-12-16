/** The two servers of the suite. They differ only in whether the scripted model is there. */
export const MODEL_SERVER = {
  url: 'http://localhost:4312',
  port: 4312,
  database: 'data/e2e.db',
  model: 'mock',
}

export const NO_MODEL_SERVER = {
  url: 'http://localhost:4313',
  port: 4313,
  database: 'data/e2e-nomodel.db',
  model: 'none',
}
