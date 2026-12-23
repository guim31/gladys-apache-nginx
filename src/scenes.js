// -----------------------------------------------------------------------------
// Scene action handler (manifest `scene_actions`, Gladys 5.1+).
//
// "Is this server online?" is already a scene condition on the device
// feature. The action is about what a condition cannot do: put the figures
// in a message ("Blog: nginx, online, 12.5 req/s, 3 connection(s)"), for a
// server added to Gladys or not. It reads the server again when the last
// read is older than 15 seconds. The integration is read-only: nothing to
// command.
//
// A server that does not answer is an answer (`reachable` false, the reason
// in the sentence): the scene goes on with it. Only a device that is not one
// of the servers of the integration is a failure, shown in red.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { ACTION_TEXT, ActionFailure, userRead } from './texts.js';

const logger = createLogger({ name: 'apache-nginx-scenes' });

export const SCENE_ACTIONS = {
  async get_server_status(hub, { fields = {} }) {
    const record = hub.find(fields.device);
    if (!record) {
      throw new ActionFailure(ACTION_TEXT.unknownServer);
    }
    await userRead(() => hub.refreshIfStale(record), logger);
    const language = hub.config.language;
    const sentence = `${hub.report(record)[language]}.`;
    if (!hub.isOnline(record) || record.error) {
      return {
        reachable: false,
        server_type: hub.modelOf(record),
        active_connections: 0,
        requests_per_second: 0,
        busy_workers: 0,
        sentence,
      };
    }
    const { metrics } = record;
    return {
      reachable: true,
      server_type: hub.modelOf(record),
      active_connections: metrics.connections,
      requests_per_second:
        metrics.requestsPerSecond === null ? 0 : Math.round(metrics.requestsPerSecond * 10) / 10,
      busy_workers: metrics.busyWorkers ?? 0,
      sentence,
    };
  },
};
