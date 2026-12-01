import type { Refusal } from '@ruda/core';
import type { Notice } from './notice';

/**
 * The warning that tells the player why an edit was not done; undefined when the edit just
 * changes nothing visible to explain. `nameOf` names a module for the message.
 */
export function refusalNotice(
  refusal: Refusal,
  nameOf: (module: number) => string,
): Pick<Notice, 'key' | 'values'> | undefined {
  switch (refusal.reason) {
    case 'locked':
      return { key: 'game.area.locked', values: { name: nameOf(refusal.module) } };
    case 'in_use':
      return {
        key: 'game.area.inUse',
        values: { name: nameOf(refusal.module), count: refusal.count },
      };
    case 'contains_itself':
      return {
        key: 'game.area.containsItself',
        values: { name: nameOf(refusal.module), contained: nameOf(refusal.contained) },
      };
    case 'outside':
      return { key: 'game.area.tooLarge' };
    case 'occupied':
      return { key: 'game.area.occupied' };
    case 'overlap':
      return { key: 'game.area.overlap' };
    case 'turns_source':
      return { key: 'game.area.turnsSource' };
    case 'covers_name':
      return { key: 'game.area.coversName' };
    case 'splits_piston':
      return { key: 'game.area.splitsPiston' };
    case 'name_required':
      return { key: 'game.area.nameRequired' };
    case 'name_taken':
      return { key: 'game.area.nameTaken', values: { name: nameOf(refusal.module) } };
    case 'invalid_text':
      return { key: 'game.area.invalidText' };
    case 'changed':
      return undefined;
  }
}
