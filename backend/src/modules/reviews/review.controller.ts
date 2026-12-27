import { Idempotent } from '../../infra/idempotency/idempotency.interceptor';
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
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  Public,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { PaginationQueryDto } from 'src/common/pagination';
import { ReviewService } from './review.service';
import {
  CreateReviewDto,
  ListCourseReviewsQuery,
  ReplyToReviewDto,
  UpdateReviewDto,
} from './dto/review.dto';
import { Audit } from '../audit/audit.decorator';

@ApiTags('Reviews')
@Controller('reviews')
export class ReviewController {
  constructor(private readonly reviewService: ReviewService) {}

  /** Logged-in, enrolled student reviews a course (once). */
  @Idempotent()
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: CreateReviewDto) {
    return this.reviewService.create(user, body);
  }

  /**
   * A course's reviews with the star breakdown and the instructor's replies;
   * signed in, `mine` is your own review. `unreplied=true`: not answered yet
   */
  @Public()
  @Get('course/:courseId')
  findByCourse(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Query() query: ListCourseReviewsQuery,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.reviewService.findByCourse(courseId, query, user);
  }

  @Roles(Role.ADMIN)
  @Get()
  findAll(@Query() query: PaginationQueryDto) {
    return this.reviewService.findAll(query);
  }

  @Public()
  @Get(':id')
  findById(@Param('id', ParseUUIDPipe) id: string) {
    return this.reviewService.findById(id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateReviewDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviewService.update(id, body, user);
  }

  /** [Course instructor] Answer a review publicly `{ body }` (again: edit the answer) */
  @Put(':id/reply')
  reply(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReplyToReviewDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviewService.reply(id, body, user);
  }

  /** Remove the instructor's answer (the instructor, or an admin) */
  @Audit('review.reply_deleted', { target: 'review', adminOnly: true })
  @Delete(':id/reply')
  removeReply(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviewService.removeReply(id, user);
  }

  @Audit('review.deleted', { target: 'review', adminOnly: true })
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviewService.remove(id, user);
  }
}
