import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  Public,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { CurriculumService } from './curriculum.service';
import {
  CreateSectionDto,
  ReorderCurriculumDto,
  UpdateSectionDto,
} from './dto/lesson.dto';

@ApiTags('Curriculum')
@Controller()
export class CurriculumController {
  constructor(private readonly curriculum: CurriculumService) {}

  /** Sections and lesson outline, with a `locked` flag per lesson for the viewer */
  @Public()
  @Get('courses/:courseId/curriculum')
  get(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @CurrentUser() viewer?: AuthUser,
  ) {
    return this.curriculum.getCurriculum(courseId, viewer);
  }

  /** [Owner] Re-order sections and lessons in one call (lessons may change section) */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Put('courses/:courseId/curriculum/order')
  reorder(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() body: ReorderCurriculumDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.curriculum.reorder(courseId, body, user);
  }

  /** [Owner] Add a section */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Post('courses/:courseId/sections')
  createSection(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() body: CreateSectionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.curriculum.createSection(courseId, body, user);
  }

  /** [Owner] Rename / move a section */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Patch('sections/:id')
  updateSection(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateSectionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.curriculum.updateSection(id, body, user);
  }

  /** [Owner] Delete an empty section */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Delete('sections/:id')
  deleteSection(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.curriculum.deleteSection(id, user);
  }
}
