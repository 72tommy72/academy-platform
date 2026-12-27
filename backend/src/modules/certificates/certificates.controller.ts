import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ApiProduces, ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  Public,
} from 'src/common/decorators/auth.decorators';
import { PaginationQueryDto } from 'src/common/pagination';
import { CertificatesService } from './certificates.service';

@ApiTags('Certificates')
@Controller('certificates')
export class CertificatesController {
  constructor(private readonly certificates: CertificatesService) {}

  /** My certificates */
  @Get('me')
  findMine(
    @CurrentUser('id') userId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.certificates.findMine(userId, query);
  }

  /** Public: check that a certificate is genuine */
  @Public()
  @Get('verify/:code')
  verify(@Param('code') code: string) {
    return this.certificates.verify(code);
  }

  /** Public: certificate PDF by verification code (shareable link) */
  @Public()
  @Get('verify/:code/pdf')
  @ApiProduces('application/pdf')
  @Header('Content-Type', 'application/pdf')
  async pdfByCode(@Param('code') code: string) {
    const { pdf, filename } = await this.certificates.pdfByCode(code);
    return new StreamableFile(pdf, {
      disposition: `inline; filename="${filename}"`,
    });
  }

  /** Download one of my certificates as PDF */
  @Get(':id/pdf')
  @ApiProduces('application/pdf')
  @Header('Content-Type', 'application/pdf')
  async pdf(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    const { pdf, filename } = await this.certificates.pdfById(id, user);
    return new StreamableFile(pdf, {
      disposition: `attachment; filename="${filename}"`,
    });
  }
}
