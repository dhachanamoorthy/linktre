import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
} from 'class-validator';
import { LINK_URL_OPTIONS, MAX_LINKS_PER_TREE } from '../tree/tree.constants';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateLinkDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  title: string;

  /** Full http(s) URL. */
  @Transform(trim)
  @IsUrl(LINK_URL_OPTIONS)
  @MaxLength(2048)
  url: string;

  /** Defaults to true. */
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class UpdateLinkDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  title?: string;

  @IsOptional()
  @Transform(trim)
  @IsUrl(LINK_URL_OPTIONS)
  @MaxLength(2048)
  url?: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class ReorderLinksDto {
  /** Every link id of the tree, in the new order. */
  @IsArray()
  @ArrayMaxSize(MAX_LINKS_PER_TREE)
  @ArrayUnique()
  @IsString({ each: true })
  ids: string[];
}
