/* 1–5 stars, as radio buttons so it works with a keyboard and screen readers. */
export default function StarRating({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <fieldset className="ops-stars">
      <legend>Your rating</legend>
      {[1, 2, 3, 4, 5].map((n) => (
        <label key={n} className={n <= value ? "is-on" : ""}>
          <input type="radio" name="rating" value={n} checked={value === n} onChange={() => onChange(n)} />
          <span aria-hidden="true">★</span>
          <span className="sr-only">{n} out of 5</span>
        </label>
      ))}
    </fieldset>
  );
}
