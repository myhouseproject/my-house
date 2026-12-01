// Editor icon: the kit Icon (sdk/ui/kit/icons.tsx) with the editors' historic default size of 18 px.
import { Icon as KitIcon, ICONS, type IconProps } from './kit/icons';

export function Icon({ size = 18, ...rest }: IconProps) { return <KitIcon size={size} {...rest} />; }
export { ICONS };
