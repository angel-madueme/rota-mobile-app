import { app } from './app.js';
import { config } from './config/env.js';
import { logger } from './lib/logger.js';

const server = app.listen(config.PORT, () => {
  logger.info(`Server running on port ${config.PORT} in ${config.NODE_ENV} mode`);
});

export default server;
