import { IsOptional, IsString, MaxLength } from 'class-validator';

/** Optional body of `POST /public/trees/:name/view` (JSON or form-encoded). */
export class RecordViewDto {
  /** The page's `document.referrer`; '' means direct. Only its host is kept. */
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  referrer?: string;
}
