import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, IsUrl, MaxLength } from 'class-validator';
import { IMAGE_URL_OPTIONS } from '../tree/tree.constants';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class UpdateMeDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  displayName?: string;

  /** Image URL, or null to remove the photo. */
  @IsOptional()
  @IsUrl(IMAGE_URL_OPTIONS)
  @MaxLength(2048)
  photoURL?: string | null;
}
