import {POWERPOINT_IMPORT_LIMITS} from '@core/schema/songs/textImportLimits';
import {Zip} from '../zip';

export class PowerPointZip extends Zip {
  constructor(bytes: Buffer) {
    super(bytes, POWERPOINT_IMPORT_LIMITS);
  }
}
