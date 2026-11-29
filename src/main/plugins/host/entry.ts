import {runPluginHost} from './loader';

const port = process.parentPort;
runPluginHost({
  postMessage: value => port.postMessage(value),
  listen: listener => {
    port.on('message', (event: {data: unknown}) => listener(event.data));
  },
});
