/*
  Stands for a group of tools where the strip is too narrow for them, with a
  mark in its corner. A press swaps the row for the group. Without an icon, it
  shows its content.
*/
import { html, type Html, type Translate } from './html';
import { icon as draw, type IconName } from './icons';
import { tool } from './styles';

interface Props {
  /** The `data-viewer-in` of its tools. */
  group: string;
  label: string;
  icon?: IconName;
  content?: Html;
}

export const groupButton = (_: Translate, { group, label, icon, content }: Props) => html`
<button data-viewer-group="${group}" hidden type="button" title="${label}" aria-label="${label}" class="${`${tool} relative`}">
  ${icon ? draw(icon, 'h-4 w-4') : content}
  <span aria-hidden="true" class="absolute bottom-1 right-1 h-1.5 w-1.5 bg-current opacity-60 [clip-path:polygon(100%_0,100%_100%,0_100%)]"></span>
</button>
`;
