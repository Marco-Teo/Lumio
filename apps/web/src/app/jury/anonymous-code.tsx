export function AnonymousCode({ code }: { code: string }) {
  const groups = code.split('-');
  return (
    <bdi className="jury-anonymous-code">
      {groups.map((group, index) => (
        <span key={`${index}-${group}`}>
          {group}
          {index < groups.length - 1 ? '-' : ''}
          {index < groups.length - 1 && <wbr />}
        </span>
      ))}
    </bdi>
  );
}
