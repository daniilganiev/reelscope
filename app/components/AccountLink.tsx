/** Вымышленный ник мог бы совпасть с настоящим, поэтому в демо ссылок нет. */
export function AccountLink({ username, demo, className }: { username: string; demo?: boolean; className: string }) {
  if (demo) return <span className={className}>@{username}</span>
  return (
    <a
      href={`https://www.instagram.com/${username}/`}
      target="_blank"
      rel="noreferrer"
      className={`${className} hover:text-accent`}
    >
      @{username}
    </a>
  )
}
