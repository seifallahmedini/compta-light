import { Icon } from './Icon';

export function Alert({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" className="alert">
      <Icon name="alert" size={18} />
      <span>{children}</span>
    </div>
  );
}
